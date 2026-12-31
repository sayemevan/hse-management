import { addIsoDays, daysBetween, isCompanyWideRole, zonedIsoDate } from '@hse/shared';
import { and, gte, inArray, lt } from 'drizzle-orm';

import type { JobContext, JobResult } from '../../platform/jobs';
import { NotificationService } from '../../platform/notification';
import { ReminderService } from '../../platform/reminders';
import { CompanyRepository } from '../company';
import { PermissionResolver, ProjectAudience } from '../identity';
import { project, type ProjectRow } from './project.schema';

/** US-073: the day after the expected completion date, and again when it is 30 days ago. */
const REMIND_AFTER_DAYS = [1, 30] as const;
/** A missed run still reminds within a week. */
const LATE_DAYS = 6;

/** Which of the two reminders is due, or null. */
export function endDateReminder(daysPast: number): number | null {
  return (
    REMIND_AFTER_DAYS.find((after) => daysPast >= after && daysPast <= after + LATE_DAYS) ?? null
  );
}

/** US-073 (O-378): projects that are still going after their expected completion date. */
export async function remindEndDatesPassed({
  db,
  env,
  logger,
  clock,
}: JobContext): Promise<JobResult> {
  const now = clock();
  const result: JobResult = { processed: 0, changed: 0, failed: 0 };
  const reminders = new ReminderService(db, env.JOBS, logger, clock);
  const notifications = new NotificationService(db, clock);
  const audience = new ProjectAudience(db, clock);
  const resolver = new PermissionResolver(db, clock);

  const editors = async (row: ProjectRow): Promise<string[]> => {
    const holders = async (roles: Awaited<ReturnType<ProjectAudience['projectRoles']>>) => {
      const found = new Set<string>();
      for (const { userId, roleCode } of roles)
        if ((await resolver.roleGrants(row.companyId, roleCode)).has('projects.edit'))
          found.add(userId);
      return [...found];
    };
    const own = await holders(await audience.projectRoles(row.companyId, row.id));
    if (own.length > 0) return own;
    const company = await audience.companyRoles(row.companyId);
    return holders(company.filter(({ roleCode }) => isCompanyWideRole(roleCode)));
  };

  const utcToday = zonedIsoDate(now, 'UTC');
  const rows = await db
    .select()
    .from(project)
    .where(
      and(
        inArray(project.status, ['mobilization', 'active', 'on_hold']),
        lt(project.expectedEndDate, addIsoDays(utcToday, 1)),
        gte(project.expectedEndDate, addIsoDays(utcToday, -30 - LATE_DAYS - 1)),
      ),
    )
    .all();
  const companies = await new CompanyRepository(db).findOperatingByIds([
    ...new Set(rows.map((row) => row.companyId)),
  ]);
  for (const company of companies) {
    try {
      const today = zonedIsoDate(now, company.timeZone);
      for (const row of rows.filter((r) => r.companyId === company.id)) {
        if (!row.expectedEndDate) continue;
        const after = endDateReminder(daysBetween(row.expectedEndDate, today));
        if (after === null) continue;
        result.processed += 1;
        const recipients = await editors(row);
        if (recipients.length === 0) continue;
        const outcome = await reminders.sendOnce({
          key: `project:${row.id}:end_date:${row.expectedEndDate}:${String(after)}`,
          companyId: company.id,
          template: 'project.end_date_passed',
          emails: [],
          statements: notifications.entries({
            type: 'project.end_date_passed',
            companyId: company.id,
            projectId: row.id,
            entityType: 'project',
            entityId: row.id,
            actorUserId: null,
            params: { projectCode: row.code, projectName: row.name, dueOn: row.expectedEndDate },
            recipients,
          }),
        });
        if (outcome === 'sent') result.changed += 1;
      }
    } catch (error) {
      result.failed += 1;
      logger.error('project date reminders failed', { error, companyId: company.id });
    }
  }
  return result;
}
