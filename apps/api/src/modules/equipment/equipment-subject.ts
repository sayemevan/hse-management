import {
  addIsoDays,
  EQUIPMENT_LIMITS,
  EQUIPMENT_SUBJECT,
  equipmentNextDue,
  generateId,
  inspectionReference,
  zonedIsoDate,
} from '@hse/shared';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';

import type { Statement } from '../../database/unit-of-work';
import { CompanyRepository } from '../company';
import { PermissionResolver } from '../identity';
import {
  type InspectableInput,
  type InspectionChange,
  type InspectionSubject,
  InspectionSubjectInvalidError,
} from '../inspection';
import { EquipmentContext, equipmentLabel } from './equipment-context';
import { EquipmentNotOnProjectError, EquipmentRetiredError } from './equipment.errors';
import {
  equipment,
  equipmentAssignment,
  equipmentHold,
  equipmentSchedule,
} from './equipment.schema';

/**
 * PLT-39: what an inspection means for equipment (T-130). Called once per batch with the final
 * state, so "failed but still shown as available" can't be stored.
 *
 * - submit, unsafe: a hold at once, without waiting for the review (O-270);
 * - approve, not unsafe: the schedules on that template move on (T-133), and the inspection's own
 *   hold ends as corrected.
 */
async function onInspectionChanged(change: InspectionChange): Promise<Statement[]> {
  const { db, companyId, after, moves, verdict, actorUserId, project } = change;
  if (!moves.includes('submit') && !moves.includes('approve')) return [];
  const clock = () => change.now;
  const ctx = new EquipmentContext({
    db,
    meta: change.meta,
    clock,
    resolver: new PermissionResolver(db, clock),
  });
  const item = await ctx.item(companyId, after.subjectId ?? '');
  if (!item || !verdict) return [];
  const [company] = await new CompanyRepository(db).findManyByIds([companyId]);
  const tenant = { id: companyId, timeZone: company?.timeZone ?? 'UTC' };
  const at = { companyId, item, project, actorUserId };
  const reference = inspectionReference(project.code, after.number) ?? '';
  const now = new Date(change.now);
  const statements: Statement[] = [];
  const own = and(eq(equipmentHold.inspectionId, after.id), isNull(equipmentHold.closedAt));
  const hold = await db.select().from(equipmentHold).where(own).get();

  if (moves.includes('submit')) {
    statements.push(
      ctx.historyEntry(at, 'equipment.inspected', {
        snapshot: { inspectionReference: reference, verdict },
      }),
    );
    if (verdict === 'unsafe' && !hold) {
      const id = generateId();
      statements.push(
        db.insert(equipmentHold).values({
          id,
          companyId,
          equipmentId: item.id,
          projectId: project.id,
          kind: 'failed_inspection',
          inspectionId: after.id,
          description: null,
          openedAt: now,
          openedBy: actorUserId,
          version: 1,
        }),
        ...ctx.record(at, 'equipment.hold_opened', {
          newValue: {
            holdId: id,
            kind: 'failed_inspection',
            inspection: reference,
          },
          snapshot: {
            holdKind: 'failed_inspection',
            inspectionReference: reference,
          },
        }),
        ...(await ctx.notifyHolders(tenant, item, 'equipment.unavailable', actorUserId)),
      );
    }
  }

  if (moves.includes('approve') && verdict !== 'unsafe') {
    const doneOn = after.inspectedOn ?? zonedIsoDate(change.now, tenant.timeZone);
    const schedules = await db
      .select()
      .from(equipmentSchedule)
      .where(
        and(
          eq(equipmentSchedule.equipmentId, item.id),
          eq(equipmentSchedule.templateId, after.templateId),
          eq(equipmentSchedule.active, true),
        ),
      )
      .all();
    for (const row of schedules) {
      // An older inspection synced or approved late never moves the date back.
      if (row.lastDoneOn !== null && row.lastDoneOn >= doneOn) continue;
      const nextDueOn = equipmentNextDue(doneOn, row.intervalUnit, row.intervalCount);
      statements.push(
        db
          .update(equipmentSchedule)
          .set({
            lastDoneOn: doneOn,
            lastInspectionId: after.id,
            nextDueOn,
            version: sql`${equipmentSchedule.version} + 1`,
            updatedAt: now,
            updatedBy: actorUserId,
          })
          .where(
            and(
              eq(equipmentSchedule.id, row.id),
              or(isNull(equipmentSchedule.lastDoneOn), lt(equipmentSchedule.lastDoneOn, doneOn)),
            ),
          ),
        ...ctx.record(at, 'equipment.inspection_completed', {
          oldValue: { nextDueOn: row.nextDueOn, lastDoneOn: row.lastDoneOn },
          newValue: { nextDueOn, lastDoneOn: doneOn, inspection: reference },
          snapshot: { inspectionReference: reference, date: nextDueOn },
        }),
      );
    }
    if (hold) {
      const last = (await ctx.openHoldCount(item.id)) <= 1;
      statements.push(
        db
          .update(equipmentHold)
          .set({
            closedAt: now,
            closedBy: actorUserId,
            closeKind: 'corrected',
            version: hold.version + 1,
          })
          .where(own),
        ...ctx.record(at, 'equipment.hold_corrected', {
          newValue: { holdId: hold.id, inspection: reference },
          snapshot: { holdKind: hold.kind, inspectionReference: reference },
        }),
        ...(last ? await ctx.notifyHolders(tenant, item, 'equipment.released', actorUserId) : []),
      );
    }
  }
  return statements;
}

/** On the project at any time from `since` to `today`. */
async function onProject(
  input: Pick<InspectableInput, 'db' | 'subjectId'> & { projectId: string },
  since: string,
  today: string,
): Promise<boolean> {
  const row = await input.db
    .select({ id: equipmentAssignment.id })
    .from(equipmentAssignment)
    .where(
      and(
        eq(equipmentAssignment.equipmentId, input.subjectId),
        eq(equipmentAssignment.projectId, input.projectId),
        sql`${equipmentAssignment.fromOn} <= ${today} and (${equipmentAssignment.toOn} is null or ${equipmentAssignment.toOn} >= ${since})`,
      ),
    )
    .limit(1)
    .get();
  return row !== undefined;
}

export const equipmentInspectionSubject: InspectionSubject = {
  module: EQUIPMENT_SUBJECT,

  async describe(db, companyId, subjectId) {
    const row = await db
      .select({ code: equipment.code, name: equipment.name })
      .from(equipment)
      .where(and(eq(equipment.companyId, companyId), eq(equipment.id, subjectId)))
      .get();
    return row ? { label: equipmentLabel(row) } : null;
  },

  async assertInspectable(input) {
    const { db, tenant, project, granted, now, capturedAt, offline } = input;
    if (!granted.has('projects.equipment.view')) throw new InspectionSubjectInvalidError();
    const row = await db
      .select({ retiredAt: equipment.retiredAt })
      .from(equipment)
      .where(and(eq(equipment.companyId, tenant.id), eq(equipment.id, input.subjectId)))
      .get();
    if (!row) throw new InspectionSubjectInvalidError();
    // T-138: work finished on the device isn't lost because the item left or was retired since.
    if (row.retiredAt && !(offline && capturedAt <= row.retiredAt.getTime()))
      throw new EquipmentRetiredError();
    const today = zonedIsoDate(now, tenant.timeZone);
    const since = offline ? addIsoDays(today, -EQUIPMENT_LIMITS.offlineGraceDays) : today;
    if (!(await onProject({ db, subjectId: input.subjectId, projectId: project.id }, since, today)))
      throw new EquipmentNotOnProjectError();
  },

  async href({ db, tenant, subjectId, projectId, granted, now }) {
    if (!granted.has('projects.equipment.view')) return null;
    const today = zonedIsoDate(now, tenant.timeZone);
    return (await onProject({ db, subjectId, projectId }, today, today))
      ? `/projects/${projectId}/equipment/${subjectId}`
      : null;
  },

  onInspectionChanged,
};
