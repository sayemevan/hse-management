import { DOCUMENT_LIMITS } from '@hse/shared';
import { and, asc, eq, isNotNull, isNull, lte } from 'drizzle-orm';

import { UnitOfWork } from '../../database/unit-of-work';
import { AuditLogService } from '../../platform/audit-log';
import { FileStorageService } from '../../platform/file-storage';
import type { JobResult, ScheduledJob } from '../../platform/jobs';
import { document, documentVersion } from './document.schema';

const PER_RUN = 200;

/**
 * T-155, O-317: 90 days after a document was deleted, its files are handed to `files.purge`
 * (which removes the bytes 30 days later). The document, its versions and their checksums stay.
 */
export const documentPurgeJob: ScheduledJob = {
  name: 'documents.purge',
  async run({ db, env, clock, logger, runId }): Promise<JobResult> {
    const files = new FileStorageService(db, env.FILES, clock);
    const audit = new AuditLogService(
      db,
      { requestId: runId, ipAddress: null, userAgent: null },
      clock,
    );
    const now = new Date(clock());
    const cutoff = new Date(clock() - DOCUMENT_LIMITS.recoveryDays * 86_400_000);
    const rows = await db
      .select()
      .from(document)
      .where(
        and(
          isNotNull(document.deletedAt),
          lte(document.deletedAt, cutoff),
          isNull(document.filesRemovedAt),
        ),
      )
      .orderBy(asc(document.deletedAt))
      .limit(PER_RUN)
      .all();
    const result: JobResult = { processed: rows.length, changed: 0, failed: 0 };
    for (const row of rows) {
      try {
        const versions = await db
          .select({ number: documentVersion.number, fileId: documentVersion.fileId })
          .from(documentVersion)
          .where(eq(documentVersion.documentId, row.id))
          .all();
        const fileIds = [...new Set(versions.map((version) => version.fileId))];
        await new UnitOfWork(db)
          .add(
            ...fileIds.map((fileId) => files.remove(fileId, null)),
            db
              .update(document)
              .set({ filesRemovedAt: now, version: row.version + 1 })
              .where(and(eq(document.id, row.id), eq(document.version, row.version))),
            audit.entry({
              action: 'document.files_removed',
              actorUserId: null,
              companyId: row.companyId,
              projectId: row.projectId,
              entityType: 'document',
              entityId: row.id,
              newValue: { versions: versions.length, files: fileIds.length },
            }),
          )
          .commit();
        result.changed += 1;
      } catch (error) {
        result.failed += 1;
        logger.error('document file removal failed', { documentId: row.id, error });
      }
    }
    return result;
  },
};
