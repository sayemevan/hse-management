import {
  addIsoDays,
  drillReference,
  EMERGENCY_LIMITS,
  type EmergencyAccessDto,
  type NotificationParams,
  type NotificationType,
  zonedIsoDate,
} from '@hse/shared';
import { and, eq, isNull, lt } from 'drizzle-orm';

import type { JobContext, JobResult, ScheduledJob } from '../../platform/jobs';
import { NotificationService } from '../../platform/notification';
import { ReminderService } from '../../platform/reminders';
import { CompanyRepository } from '../company';
import { PermissionResolver, ProjectAudience } from '../identity';
import { ProjectDirectory } from '../project';
import { DrillService } from './drill.service';
import { emergencyAccess, EmergencyContext, isOpenProject } from './emergency-context';
import { emergencyDrill, emergencyPlan } from './emergency.schema';

interface Notice {
  type: NotificationType;
  keys: string[];
  entityType: string;
  entityId: string;
  params: NotificationParams;
  recipients: readonly string[];
  may: (access: EmergencyAccessDto) => boolean;
}

/**
 * T-151, O-305: daily, after `equipment.due`. Fire and evacuation drills that are due within 14
 * days or overdue, planned drills nobody recorded, and plan reviews. The reminder keys and the
 * notifications are one batch, so a failed run loses nothing.
 */
export const emergencyDueJob: ScheduledJob = {
  name: 'emergency.due',
  async run({ db, env, logger, clock }: JobContext): Promise<JobResult> {
    const now = clock();
    const result: JobResult = { processed: 0, changed: 0, failed: 0 };
    const resolver = new PermissionResolver(db, clock);
    const reminders = new ReminderService(db, env.JOBS, logger, clock);
    const notifications = new NotificationService(db, clock);
    const audience = new ProjectAudience(db, clock);
    const drills = new DrillService(
      new EmergencyContext({
        db,
        meta: { requestId: 'emergency.due', ipAddress: null, userAgent: null },
        clock,
        bucket: env.FILES,
        resolver,
      }),
    );
    const [plans, planned] = await Promise.all([
      db.select().from(emergencyPlan).where(eq(emergencyPlan.status, 'approved')).all(),
      db
        .select()
        .from(emergencyDrill)
        .where(
          and(
            eq(emergencyDrill.status, 'planned'),
            isNull(emergencyDrill.cancelledAt),
            lt(emergencyDrill.plannedAt, new Date(now)),
          ),
        )
        .all(),
    ]);
    const companies = await new CompanyRepository(db).findOperatingByIds([
      ...new Set([...plans, ...planned].map((row) => row.companyId)),
    ]);

    for (const company of companies) {
      const today = zonedIsoDate(now, company.timeZone);
      const mine = [...plans, ...planned].filter((row) => row.companyId === company.id);
      const projects = await new ProjectDirectory(db).getMany(company.id, [
        ...new Set(mine.map((row) => row.projectId)),
      ]);
      for (const project of projects.values()) {
        if (!isOpenProject(project.status)) continue;
        try {
          const holders = (permission: string) =>
            audience.projectPermissionHolders(
              company.id,
              project.id,
              `projects.emergency.${permission}`,
              resolver,
            );
          const notices: Notice[] = [];
          const plan = plans.find((row) => row.projectId === project.id);
          if (plan) {
            const managers = await holders('manage');
            const manage = (access: EmergencyAccessDto) => access.manage;
            const next = await drills.next({ tenant: company as never, project });
            for (const [type, due] of [
              ['emergency.drill_overdue', next.filter((d) => d.daysLeft < 0)],
              [
                'emergency.drill_due',
                next.filter(
                  (d) => d.daysLeft >= 0 && d.daysLeft <= EMERGENCY_LIMITS.drillNoticeDays,
                ),
              ],
            ] as const)
              for (const d of due)
                notices.push({
                  type,
                  keys: [`${type}:${project.id}:${d.type}:${d.dueOn}`],
                  entityType: 'project',
                  entityId: project.id,
                  params: { drillTypes: [d.type] },
                  recipients: managers,
                  may: manage,
                });
            if (plan.reviewOn) {
              const overdue = plan.reviewOn < today;
              if (overdue || plan.reviewOn <= addIsoDays(today, EMERGENCY_LIMITS.reviewNoticeDays)) {
                const type = overdue
                  ? ('emergency.plan_review_overdue' as const)
                  : ('emergency.plan_review_due' as const);
                notices.push({
                  type,
                  keys: [`${type}:${plan.id}:${plan.reviewOn}`],
                  entityType: 'emergency_plan',
                  entityId: plan.id,
                  params: { planRevision: plan.revision, dueOn: plan.reviewOn },
                  recipients: overdue ? [...managers, ...(await holders('approve'))] : managers,
                  may: (access) => access.manage || (overdue && access.approve),
                });
              }
            }
          }
          for (const drill of planned) {
            if (drill.projectId !== project.id || !drill.plannedAt) continue;
            const plannedOn = zonedIsoDate(drill.plannedAt.getTime(), company.timeZone);
            if (plannedOn >= today) continue;
            notices.push({
              type: 'emergency.drill_not_recorded',
              keys: [`emergency.drill_not_recorded:${drill.id}:${plannedOn}`],
              entityType: 'emergency_drill',
              entityId: drill.id,
              params: {
                drillReference: drillReference(project.code, drill.number),
                drillTitle: drill.title,
              },
              recipients: [drill.coordinatorId],
              may: (access) => access.record,
            });
          }
          result.processed += notices.length;
          const unsent = await reminders.unsent(notices.flatMap((n) => n.keys));
          for (const notice of merged(notices.filter((n) => n.keys.every((k) => unsent.has(k))))) {
            const recipients: string[] = [];
            for (const id of new Set(notice.recipients))
              if (
                notice.may(
                  emergencyAccess(await resolver.projectPermissions(id, company.id, project.id)),
                )
              )
                recipients.push(id);
            // Nobody to tell yet: no key is written, so the first one who can act is told.
            if (recipients.length === 0) continue;
            await reminders.sendDigest({
              keys: notice.keys,
              companyId: company.id,
              template: notice.type,
              statements: notifications.entries({
                type: notice.type,
                companyId: company.id,
                projectId: project.id,
                entityType: notice.entityType,
                entityId: notice.entityId,
                actorUserId: null,
                params: { projectCode: project.code, ...notice.params },
                recipients,
              }),
            });
            result.changed += notice.keys.length;
          }
        } catch (error) {
          result.failed += 1;
          logger.error('emergency reminders failed', {
            companyId: company.id,
            projectId: project.id,
            error: String(error),
          });
        }
      }
    }
    return result;
  },
};

/** One digest per project and type: fire and evacuation drills due together are one notice. */
function merged(notices: readonly Notice[]): Notice[] {
  const result: Notice[] = [];
  for (const notice of notices) {
    const same = result.find((n) => n.type === notice.type && n.entityId === notice.entityId);
    if (!same) result.push({ ...notice, keys: [...notice.keys], params: { ...notice.params } });
    else {
      same.keys.push(...notice.keys);
      same.params.drillTypes = [
        ...(same.params.drillTypes ?? []),
        ...(notice.params.drillTypes ?? []),
      ];
    }
  }
  return result;
}
