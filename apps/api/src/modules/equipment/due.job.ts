import {
  addIsoDays,
  daysBetween,
  dueReminderThreshold,
  EQUIPMENT_LIMITS,
  equipmentDueState,
  type NotificationType,
  zonedIsoDate,
} from '@hse/shared';
import { and, eq, isNull, lte, sql } from 'drizzle-orm';

import type { JobContext, JobResult, ScheduledJob } from '../../platform/jobs';
import { NotificationService } from '../../platform/notification';
import { ReminderService } from '../../platform/reminders';
import { CompanyRepository } from '../company';
import { PermissionResolver, ProjectAudience } from '../identity';
import { InspectionDirectory } from '../inspection';
import { ProjectDirectory } from '../project';
import {
  equipment,
  equipmentAssignment,
  equipmentCertificate,
  equipmentSchedule,
} from './equipment.schema';

/** The longest notice (30 days for a schedule and for a certificate) plus a day of slack. */
const LOOKAHEAD_DAYS = EQUIPMENT_LIMITS.noticeDaysMax + 1;

interface Notice {
  type: NotificationType;
  equipmentId: string;
  /** Without the project: an item on two projects is in both digests (PLT-40). */
  key: string;
}

/**
 * T-137, O-279: daily, after `inspections.due`. Schedules that become due soon or overdue and
 * certificates at 30 days, 7 days and on the day, as one digest per project, type and person
 * (`projects.equipment.manage`). The reminder keys and the notifications are one batch, so a
 * failed run loses nothing.
 */
export const equipmentDueJob: ScheduledJob = {
  name: 'equipment.due',
  async run({ db, env, logger, clock }: JobContext): Promise<JobResult> {
    const now = clock();
    const result: JobResult = { processed: 0, changed: 0, failed: 0 };
    const resolver = new PermissionResolver(db, clock);
    const reminders = new ReminderService(db, env.JOBS, logger, clock);
    const notifications = new NotificationService(db, clock);
    const audience = new ProjectAudience(db, clock);
    const inspections = new InspectionDirectory(db, resolver);
    const until = addIsoDays(zonedIsoDate(now, 'UTC'), LOOKAHEAD_DAYS);

    const [schedules, certificates] = await Promise.all([
      db
        .select({ row: equipmentSchedule })
        .from(equipmentSchedule)
        .innerJoin(equipment, eq(equipment.id, equipmentSchedule.equipmentId))
        .where(
          and(
            eq(equipmentSchedule.active, true),
            lte(equipmentSchedule.nextDueOn, until),
            isNull(equipment.retiredAt),
          ),
        )
        .all(),
      db
        .select({ row: equipmentCertificate })
        .from(equipmentCertificate)
        .innerJoin(equipment, eq(equipment.id, equipmentCertificate.equipmentId))
        .where(
          and(
            isNull(equipmentCertificate.voidedAt),
            isNull(equipmentCertificate.replacedAt),
            lte(equipmentCertificate.expiresOn, until),
            isNull(equipment.retiredAt),
          ),
        )
        .all(),
    ]);
    const companies = await new CompanyRepository(db).findOperatingByIds([
      ...new Set([...schedules, ...certificates].map(({ row }) => row.companyId)),
    ]);

    for (const company of companies) {
      try {
        const today = zonedIsoDate(now, company.timeZone);
        const templates = await inspections.templates(company.id);
        const notices: Notice[] = [];
        for (const { row } of schedules) {
          if (row.companyId !== company.id || (templates.get(row.templateId)?.retired ?? true))
            continue;
          const state = equipmentDueState(row.nextDueOn, row.noticeDays, today);
          if (state === 'overdue' || (state === 'due_soon' && row.noticeDays > 0))
            notices.push({
              type:
                state === 'overdue' ? 'equipment.inspection_overdue' : 'equipment.inspection_due',
              equipmentId: row.equipmentId,
              key: `equipment:schedule:${row.id}:${state}:${row.nextDueOn}`,
            });
        }
        for (const { row } of certificates) {
          if (row.companyId !== company.id || !row.expiresOn) continue;
          const threshold = dueReminderThreshold(daysBetween(today, row.expiresOn));
          if (threshold === null) continue;
          notices.push({
            type:
              threshold === 0 ? 'equipment.certificate_expired' : 'equipment.certificate_expiring',
            equipmentId: row.equipmentId,
            key: `equipment:certificate:${row.id}:${String(threshold)}`,
          });
        }
        if (notices.length === 0) continue;
        const assignments = await db
          .select({
            equipmentId: equipmentAssignment.equipmentId,
            projectId: equipmentAssignment.projectId,
          })
          .from(equipmentAssignment)
          .where(
            and(
              eq(equipmentAssignment.companyId, company.id),
              sql`${equipmentAssignment.fromOn} <= ${today} and (${equipmentAssignment.toOn} is null or ${equipmentAssignment.toOn} >= ${today})`,
            ),
          )
          .all();
        const projects = await new ProjectDirectory(db).getMany(company.id, [
          ...new Set(assignments.map((a) => a.projectId)),
        ]);
        for (const project of projects.values()) {
          if (project.status === 'archived') continue;
          const here = new Set(
            assignments.filter((a) => a.projectId === project.id).map((a) => a.equipmentId),
          );
          const mine = notices.filter((n) => here.has(n.equipmentId));
          if (mine.length === 0) continue;
          result.processed += mine.length;
          const holders = await audience.projectPermissionHolders(
            company.id,
            project.id,
            'projects.equipment.manage',
            resolver,
          );
          const recipients: string[] = [];
          for (const userId of holders) {
            const granted = await resolver.projectPermissions(userId, company.id, project.id);
            if (granted.has('projects.view') && granted.has('projects.equipment.view'))
              recipients.push(userId);
          }
          // Nobody to tell yet: no key is written, so the first manager is told.
          if (recipients.length === 0) continue;
          const keyOf = (n: Notice) => `${n.key}:${project.id}`;
          const unsent = await reminders.unsent(mine.map(keyOf));
          for (const type of new Set(mine.map((n) => n.type))) {
            const fresh = mine.filter((n) => n.type === type && unsent.has(keyOf(n)));
            if (fresh.length === 0) continue;
            await reminders.sendDigest({
              keys: fresh.map(keyOf),
              companyId: company.id,
              template: type,
              statements: notifications.entries({
                type,
                companyId: company.id,
                projectId: project.id,
                entityType: 'project',
                entityId: project.id,
                actorUserId: null,
                params: { projectCode: project.code, count: fresh.length },
                recipients,
              }),
            });
            result.changed += fresh.length;
          }
        }
      } catch (error) {
        result.failed += 1;
        logger.error('equipment reminders failed', {
          companyId: company.id,
          error: String(error),
        });
      }
    }
    return result;
  },
};
