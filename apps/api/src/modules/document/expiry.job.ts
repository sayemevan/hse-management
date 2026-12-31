import {
  addIsoDays,
  daysBetween,
  documentReference,
  dueReminderThreshold,
  zonedIsoDate,
} from '@hse/shared';
import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';

import type { JobContext, JobResult, ScheduledJob } from '../../platform/jobs';
import { ReminderService } from '../../platform/reminders';
import { type CompanyRow, CompanyRepository } from '../company';
import { PermissionResolver } from '../identity';
import { ProjectDirectory } from '../project';
import { documentAccess } from './document-access';
import { DocumentContext } from './document-context';
import {
  document,
  documentFollower,
  documentGrant,
  type DocumentRow,
  documentVersion,
} from './document.schema';

/** The first reminder (EXPIRY_REMINDER_DAYS) and a day of slack for time zones. */
const LOOKAHEAD_DAYS = 31;
/** A missed run still tells people within a week. An old date given today tells nobody. */
const LATE_DAYS = 7;

interface Due {
  row: DocumentRow;
  daysLeft: number;
  key: string;
  type: 'document.expiring' | 'document.expired';
}

/**
 * US-074: 30 days before, 7 days before and on the last day, to the uploader of the present
 * version, the followers and the managers of the library, as far as they may open the document.
 * One notification per person, library and day (T-137); the keys hold the date, so a new date
 * reminds again.
 */
export const documentExpiryJob: ScheduledJob = {
  name: 'documents.expiry',
  async run({ db, env, logger, clock }: JobContext): Promise<JobResult> {
    const now = clock();
    const result: JobResult = { processed: 0, changed: 0, failed: 0 };
    const reminders = new ReminderService(db, env.JOBS, logger, clock);
    const ctx = new DocumentContext({
      db,
      meta: { requestId: 'document-expiry-job', ipAddress: null, userAgent: null },
      clock,
      bucket: env.FILES,
      resolver: new PermissionResolver(db, clock),
    });
    const utcToday = zonedIsoDate(now, 'UTC');
    const rows = await db
      .select()
      .from(document)
      .where(
        and(
          isNull(document.deletedAt),
          gte(document.expiresOn, addIsoDays(utcToday, -LATE_DAYS - 1)),
          lte(document.expiresOn, addIsoDays(utcToday, LOOKAHEAD_DAYS)),
        ),
      )
      .all();
    const companies = await new CompanyRepository(db).findOperatingByIds([
      ...new Set(rows.map((row) => row.companyId)),
    ]);

    for (const company of companies) {
      const today = zonedIsoDate(now, company.timeZone);
      const libraries = new Map<string | null, Due[]>();
      for (const row of rows.filter((r) => r.companyId === company.id)) {
        const expiresOn = row.expiresOn ?? today;
        const daysLeft = daysBetween(today, expiresOn);
        const threshold = dueReminderThreshold(daysLeft);
        if (threshold === null || daysLeft < -LATE_DAYS) continue;
        const list = libraries.get(row.projectId) ?? [];
        list.push({
          row,
          daysLeft,
          key: `document:${row.id}:${expiresOn}:${String(threshold)}`,
          type: daysLeft < 0 ? 'document.expired' : 'document.expiring',
        });
        libraries.set(row.projectId, list);
      }
      for (const [projectId, all] of libraries) {
        try {
          const unsent = await reminders.unsent(all.map((due) => due.key));
          const fresh = all.filter((due) => unsent.has(due.key));
          if (fresh.length === 0) continue;
          result.processed += fresh.length;
          result.changed += await remind(ctx, reminders, company, projectId, fresh);
        } catch (error) {
          result.failed += 1;
          logger.error('document expiry reminders failed', {
            error,
            companyId: company.id,
            projectId,
          });
        }
      }
    }
    return result;
  },
};

/** One library: who hears of which documents. Returns how many documents somebody heard of. */
async function remind(
  ctx: DocumentContext,
  reminders: ReminderService,
  company: CompanyRow,
  projectId: string | null,
  fresh: Due[],
): Promise<number> {
  const { db } = ctx;
  const project = projectId ? await new ProjectDirectory(db).get(company.id, projectId) : null;
  if (projectId && (!project || project.status === 'archived')) return 0;
  const ids = sql`(select value from json_each(${JSON.stringify(fresh.map(({ row }) => row.id))}))`;
  const [versions, followers, grants, members] = await Promise.all([
    db
      .select({ documentId: documentVersion.documentId, userId: documentVersion.createdBy })
      .from(documentVersion)
      .innerJoin(document, eq(document.currentVersionId, documentVersion.id))
      .where(inArray(documentVersion.documentId, ids))
      .all(),
    db
      .select({ documentId: documentFollower.documentId, userId: documentFollower.userId })
      .from(documentFollower)
      .where(inArray(documentFollower.documentId, ids))
      .all(),
    db.select().from(documentGrant).where(inArray(documentGrant.documentId, ids)).all(),
    ctx.members({ tenant: company, project: project ?? null }),
  ]);
  const interested = new Set([...versions, ...followers].map((r) => `${r.documentId}:${r.userId}`));
  const lists = new Map<string, { userId: string; type: Due['type']; documents: Due[] }>();
  for (const due of fresh) {
    const own = grants.filter((grant) => grant.documentId === due.row.id);
    const facts = {
      access: due.row.access,
      createdBy: due.row.createdBy,
      deletedAt: due.row.deletedAt,
      roles: own.filter((g) => g.kind === 'role').map((g) => g.subject),
      userIds: own.filter((g) => g.kind === 'user').map((g) => g.subject),
    };
    for (const viewer of members.values()) {
      if (!viewer.manage && !interested.has(`${due.row.id}:${viewer.userId}`)) continue;
      // T-41: a restricted document isn't named or counted for anybody else.
      if (!documentAccess(viewer, facts).view) continue;
      const key = `${viewer.userId}:${due.type}`;
      const list = lists.get(key) ?? { userId: viewer.userId, type: due.type, documents: [] };
      list.documents.push(due);
      lists.set(key, list);
    }
  }
  const statements = [...lists.values()].flatMap(({ userId, type, documents }) => {
    const [only] = documents;
    const single = documents.length === 1 && only ? only : null;
    return ctx.notifications.entries({
      type,
      companyId: company.id,
      projectId,
      entityType: single ? 'document' : 'document_library',
      entityId: single ? single.row.id : (projectId ?? company.id),
      actorUserId: null,
      params: {
        count: documents.length,
        ...(project ? { projectCode: project.code, projectName: project.name } : {}),
        ...(single
          ? {
              documentReference: documentReference(project?.code ?? null, single.row.number),
              documentTitle: single.row.title,
              expiresOn: single.row.expiresOn ?? undefined,
              daysLeft: single.daysLeft,
            }
          : {}),
      },
      recipients: [userId],
    });
  });
  await reminders.sendDigest({
    keys: fresh.map((due) => due.key),
    companyId: company.id,
    template: 'document.expiry',
    statements,
  });
  return statements.length > 0 ? fresh.length : 0;
}
