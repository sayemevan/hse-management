import { and, asc, eq, isNotNull, isNull, lte, or } from 'drizzle-orm';

import { UnitOfWork } from '../../database/unit-of-work';
import { AuditLogService } from '../../platform/audit-log';
import { FileStorageService } from '../../platform/file-storage';
import { type JobResult, publishJobs, type ScheduledJob } from '../../platform/jobs';
import { keepSince } from './report-access';
import { BUILDING_MS, failRun } from './report.consumer';
import { reportRun } from './report.schema';
import { UNFINISHED } from './report.service';

const WAITING_MS = 5 * 60_000;
const GIVE_UP_MS = 60 * 60_000;
const PER_RUN = 200;

/** T-169, every 15 minutes: sends lost messages again and ends what waited for over an hour. */
export const reportRecoverJob: ScheduledJob = {
  name: 'reports.recover',
  async run({ db, env, clock, logger }): Promise<JobResult> {
    const now = clock();
    const rows = await db
      .select()
      .from(reportRun)
      .where(
        and(
          UNFINISHED,
          lte(reportRun.createdAt, new Date(now - WAITING_MS)),
          or(
            eq(reportRun.state, 'queued'),
            lte(reportRun.startedAt, new Date(now - BUILDING_MS)),
          ),
        ),
      )
      .orderBy(asc(reportRun.createdAt))
      .limit(PER_RUN)
      .all();
    const result: JobResult = { processed: rows.length, changed: 0, failed: 0 };
    const again: string[] = [];
    for (const row of rows) {
      if (row.createdAt.getTime() > now - GIVE_UP_MS) {
        again.push(row.id);
        continue;
      }
      try {
        await failRun({ db, clock }, row, 'timeout');
        result.changed += 1;
      } catch (error) {
        // It ended in this moment, or the database failed: the next run looks again.
        result.failed += 1;
        logger.error('ending a report failed', { runId: row.id, error });
      }
    }
    await publishJobs(
      env.JOBS,
      again.map((runId) => ({ type: 'report.generate' as const, runId })),
      logger,
    );
    result.changed += again.length;
    return result;
  },
};

/** O-341, daily before `files.purge`: files older than 12 months go, their entry stays. */
export const reportPurgeJob: ScheduledJob = {
  name: 'reports.purge',
  async run({ db, env, clock, logger, runId }): Promise<JobResult> {
    const files = new FileStorageService(db, env.FILES, clock);
    const audit = new AuditLogService(
      db,
      { requestId: runId, ipAddress: null, userAgent: null },
      clock,
    );
    const rows = await db
      .select()
      .from(reportRun)
      .where(
        and(
          eq(reportRun.state, 'ready'),
          lte(reportRun.createdAt, keepSince(clock())),
          isNull(reportRun.fileRemovedAt),
          isNotNull(reportRun.fileId),
        ),
      )
      .orderBy(asc(reportRun.createdAt))
      .limit(PER_RUN)
      .all();
    const result: JobResult = { processed: rows.length, changed: 0, failed: 0 };
    for (const row of rows) {
      try {
        await new UnitOfWork(db)
          .add(
            files.remove(row.fileId ?? '', null),
            db
              .update(reportRun)
              .set({ fileRemovedAt: new Date(clock()) })
              .where(eq(reportRun.id, row.id)),
            audit.entry({
              action: 'report.file_removed',
              actorUserId: null,
              companyId: row.companyId,
              entityType: 'report_run',
              entityId: row.id,
              newValue: { report: row.reportKey, format: row.format, checksum: row.checksum },
            }),
          )
          .commit();
        result.changed += 1;
      } catch (error) {
        result.failed += 1;
        logger.error('report file removal failed', { runId: row.id, error });
      }
    }
    return result;
  },
};
