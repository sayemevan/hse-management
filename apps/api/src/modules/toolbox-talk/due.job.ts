import { addIsoDays, zonedDayStart, zonedIsoDate } from '@hse/shared';
import { and, between, eq, isNull } from 'drizzle-orm';

import type { JobContext, JobResult } from '../../platform/jobs';
import { ReminderService } from '../../platform/reminders';
import { CompanyRepository } from '../company';
import { PermissionResolver } from '../identity';
import { ProjectDirectory } from '../project';
import { ToolboxTalkContext } from './toolbox-talk-context';
import { toolboxTalk } from './toolbox-talk.schema';
import { ToolboxTalkService } from './toolbox-talk.service';

/** US-073 (O-378): the day before a planned talk, to its conductor, once per person and date. */
export async function remindTalksTomorrow({
  db,
  env,
  logger,
  clock,
}: JobContext): Promise<JobResult> {
  const now = clock();
  const result: JobResult = { processed: 0, changed: 0, failed: 0 };
  const reminders = new ReminderService(db, env.JOBS, logger, clock);
  const ctx = new ToolboxTalkContext({
    db,
    meta: { requestId: 'toolbox-talk-job', ipAddress: null, userAgent: null },
    clock,
    resolver: new PermissionResolver(db, clock),
  });
  const service = new ToolboxTalkService(ctx);
  const utcToday = zonedIsoDate(now, 'UTC');
  const rows = await db
    .select()
    .from(toolboxTalk)
    .where(
      and(
        eq(toolboxTalk.status, 'draft'),
        isNull(toolboxTalk.cancelledAt),
        // "Tomorrow" of every time zone.
        between(toolboxTalk.talkDate, utcToday, addIsoDays(utcToday, 2)),
      ),
    )
    .all();
  const companies = await new CompanyRepository(db).findOperatingByIds([
    ...new Set(rows.map((row) => row.companyId)),
  ]);
  for (const company of companies) {
    try {
      const today = zonedIsoDate(now, company.timeZone);
      const tomorrow = addIsoDays(today, 1);
      const due = rows.filter((r) => r.companyId === company.id && r.talkDate === tomorrow);
      const projects = await new ProjectDirectory(db).getMany(company.id, [
        ...new Set(due.map((row) => row.projectId)),
      ]);
      for (const row of due) {
        const project = projects.get(row.projectId);
        if (!project || project.status === 'archived') continue;
        // FR-3: planned today for tomorrow needs no reminder.
        if (row.createdAt.getTime() >= zonedDayStart(today, company.timeZone)) continue;
        result.processed += 1;
        const statements = await ctx.notify(
          'toolbox_talk.tomorrow',
          row,
          project,
          null,
          [row.conductorId],
          service.canSee(row),
        );
        if (statements.length === 0) continue;
        const outcome = await reminders.sendOnce({
          key: `toolbox-talk:${row.id}:tomorrow:${row.talkDate}:${row.conductorId}`,
          companyId: company.id,
          template: 'toolbox_talk.tomorrow',
          emails: [],
          statements,
        });
        if (outcome === 'sent') result.changed += 1;
      }
    } catch (error) {
      result.failed += 1;
      logger.error('toolbox talk reminders failed', { error, companyId: company.id });
    }
  }
  return result;
}
