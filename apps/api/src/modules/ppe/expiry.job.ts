import { addIsoDays, ppeIssueState, zonedIsoDate } from '@hse/shared';

import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import type { JobContext, JobResult, ScheduledJob } from '../../platform/jobs';
import { NotificationService } from '../../platform/notification';
import { ReminderService } from '../../platform/reminders';
import { CompanyRepository } from '../company';
import { PermissionResolver, ProjectAudience, WorkforceUserLinks } from '../identity';
import { ProjectDirectory } from '../project';
import { PpeService } from './ppe.service';

/** The longest notice an item can set (PPE_LIMITS.noticeDaysMax) plus a day of slack. */
const LOOKAHEAD_DAYS = 91;

/**
 * T-125, O-258: daily, after `workforce.expiry`. Issued rows entering their item's notice days
 * (`ppe.expiring`) or reaching their expiry date (`ppe.expired`) are reminded once per issue and
 * state (reminder key), as one digest per recipient and project: `projects.ppe.issue` holders
 * and the worker's linked user.
 */
export const ppeExpiryJob: ScheduledJob = {
  name: 'ppe.expiry',
  async run({ db, env, logger, clock }: JobContext): Promise<JobResult> {
    const now = clock();
    const result: JobResult = { processed: 0, changed: 0, failed: 0 };
    const resolver = new PermissionResolver(db, clock);
    const service = new PpeService({
      db,
      meta: { requestId: 'ppe-expiry-job', ipAddress: null, userAgent: null },
      clock,
      resolver,
    });
    const reminders = new ReminderService(db, env.JOBS, logger, clock);
    const notifications = new NotificationService(db, clock);
    const audience = new ProjectAudience(db, clock);
    const links = new WorkforceUserLinks(db);
    const rows = await service.expiringIssues(addIsoDays(zonedIsoDate(now, 'UTC'), LOOKAHEAD_DAYS));
    const companies = await new CompanyRepository(db).findOperatingByIds([...new Set(rows.map((r) => r.companyId))]);

    for (const company of companies) {
      const today = zonedIsoDate(now, company.timeZone);
      const mine = rows.filter((r) => r.companyId === company.id);
      for (const projectId of new Set(mine.map((r) => r.projectId))) {
        try {
          const project = await new ProjectDirectory(db).get(company.id, projectId);
          if (!project || project.status === 'archived') continue;
          const issuers = await audience.projectPermissionHolders(company.id, projectId, 'projects.ppe.issue', resolver);
          for (const state of ['expiring', 'expired'] as const) {
            const due = mine.filter(
              (r) => r.projectId === projectId && ppeIssueState(r, r.noticeDays, today) === state,
            );
            if (due.length === 0) continue;
            // One reminder key per issue and state: send only the new ones.
            const fresh: typeof due = [];
            const statements: Statement[] = [];
            for (const issue of due) {
              result.processed += 1;
              const outcome = await reminders.sendOnce({
                key: `ppe:${issue.id}:${state}:${issue.expiresOn ?? ''}`,
                companyId: company.id,
                template: `ppe.${state}`,
                emails: [],
              });
              if (outcome === 'sent') fresh.push(issue);
            }
            if (fresh.length === 0) continue;
            const linked = await links.usersOf(
              company.id,
              [...new Set(fresh.map((f) => f.workforceMemberId))],
            );
            const workerUsers = new Map<string, number>();
            for (const issue of fresh) {
              const user = linked.get(issue.workforceMemberId);
              if (user?.active) workerUsers.set(user.id, (workerUsers.get(user.id) ?? 0) + 1);
            }
            const type = state === 'expiring' ? 'ppe.expiring' : 'ppe.expired';
            statements.push(
              ...notifications.entries({
                type,
                companyId: company.id,
                projectId,
                entityType: 'project',
                entityId: projectId,
                actorUserId: null,
                params: { projectCode: project.code, count: fresh.length },
                recipients: issuers,
              }),
            );
            for (const [userId, count] of workerUsers) {
              if (issuers.includes(userId)) continue;
              statements.push(
                ...notifications.entries({
                  type,
                  companyId: company.id,
                  projectId: null,
                  entityType: 'project',
                  entityId: projectId,
                  actorUserId: null,
                  params: { projectCode: project.code, count },
                  recipients: [userId],
                }),
              );
            }
            if (statements.length > 0) {
              await new UnitOfWork(db).add(...statements).commit();
              result.changed += fresh.length;
            }
          }
        } catch (error) {
          result.failed += 1;
          logger.error('ppe expiry failed', { companyId: company.id, projectId, error: String(error) });
        }
      }
    }
    return result;
  },
};
