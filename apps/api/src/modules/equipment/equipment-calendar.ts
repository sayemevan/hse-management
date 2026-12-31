import { type SQL, sql } from 'drizzle-orm';

import {
  type CalendarInput,
  type CalendarRows,
  type CalendarSource,
  stateAfter,
} from '../../platform/calendar';
import { typed } from '../../platform/dashboard';
import { assigned } from './equipment-search';
import { equipment, equipmentCertificate, equipmentSchedule } from './equipment.schema';

/** The items this reader may open: those on the projects, or the whole register. */
function items(input: CalendarInput): (Pick<CalendarRows, 'projectId'> & { seen: SQL[] }) | null {
  // Equipment has no owner, so nothing of it is "mine".
  if (input.mine) return null;
  const there = assigned(input.viewer, input.projectIds);
  const register = input.viewer.company.has('equipment.manage') && !input.oneProject;
  if (!there) return null;
  return {
    seen: [
      sql`${equipment.companyId} = ${input.viewer.companyId}`,
      sql`${equipment.retiredAt} is null`,
      register ? sql`1` : sql`exists (select 1 ${there})`,
    ],
    projectId: sql`(select a.project_id ${there} order by a.from_on desc limit 1)`,
  };
}

const select = {
  equipmentId: sql`${equipment.id}`,
  code: sql`${equipment.code}`,
  name: sql`${equipment.name}`,
};
const facts = (row: Record<string, unknown>) => {
  const inside = `equipment/${String(row.equipmentId)}`;
  return {
    reference: String(row.code),
    title: typed(row.name),
    path: row.projectId ? inside : `/${inside}`,
  };
};

/** US-118: the next due date of each inspection schedule that runs. */
export const equipmentInspectionCalendarSource: CalendarSource = {
  kind: 'equipment_inspection',
  rows: (input) => {
    const its = items(input);
    return (
      its && {
        from: sql`${equipmentSchedule} inner join ${equipment} on ${equipment.id} = ${equipmentSchedule.equipmentId}`,
        where: [...its.seen, sql`${equipmentSchedule.active} = 1`],
        on: { day: sql`${equipmentSchedule.nextDueOn}` },
        id: sql`${equipmentSchedule.id}`,
        projectId: its.projectId,
        order: sql`${equipment.code}`,
        select,
        read: (row) => ({ ...facts(row), state: stateAfter(row.date, input.today, 'overdue') }),
      }
    );
  },
};

/** US-118: the expiry date of the certificates in use. */
export const equipmentCertificateCalendarSource: CalendarSource = {
  kind: 'equipment_certificate',
  rows: (input) => {
    const its = items(input);
    return (
      its && {
        from: sql`${equipmentCertificate} inner join ${equipment} on ${equipment.id} = ${equipmentCertificate.equipmentId}`,
        where: [
          ...its.seen,
          sql`${equipmentCertificate.voidedAt} is null and ${equipmentCertificate.replacedAt} is null`,
        ],
        on: { day: sql`${equipmentCertificate.expiresOn}` },
        id: sql`${equipmentCertificate.id}`,
        projectId: its.projectId,
        order: sql`${equipment.code}`,
        select: {
          ...select,
          type: sql`${equipmentCertificate.type}`,
          typeName: sql`${equipmentCertificate.typeName}`,
        },
        read: (row) => ({
          ...facts(row),
          record: {
            kind: 'equipment',
            type: String(row.type),
            name: row.typeName as string | null,
          },
          state: stateAfter(row.date, input.today, 'expired'),
        }),
      }
    );
  },
};
