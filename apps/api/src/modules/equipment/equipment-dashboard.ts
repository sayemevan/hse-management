import { and, asc, eq, isNull, sql } from 'drizzle-orm';

import { countIf } from '../../database/count-if';
import {
  type DashboardInput,
  type DashboardSource,
  figuresRow,
  seenRows,
  upcomingDays,
  WAITING_LIMIT,
} from '../../platform/dashboard';
import { equipment, equipmentAssignment, equipmentCertificate } from './equipment.schema';
import { equipmentFilters } from './equipment.service';

const VIEW = 'projects.equipment.view';

/** The equipment on the projects today, as the project's list shows it (T-135). */
function onProjects(input: DashboardInput) {
  const seen = seenRows(input, equipmentAssignment.projectId, VIEW);
  return (
    seen &&
    and(
      eq(equipment.companyId, input.viewer.companyId),
      isNull(equipment.retiredAt),
      sql`${equipmentAssignment.fromOn} <= ${input.today}`,
      sql`(${equipmentAssignment.toOn} is null or ${equipmentAssignment.toOn} >= ${input.today})`,
      // An item is on a project once, even when two dated rows meet on the same day.
      sql`not exists (select 1 from equipment_assignment b
        where b.equipment_id = ${equipmentAssignment.equipmentId} and b.project_id = ${equipmentAssignment.projectId}
          and b.id < ${equipmentAssignment.id} and b.from_on <= ${input.today}
          and (b.to_on is null or b.to_on >= ${input.today}))`,
      seen,
    )
  );
}

/** PLT-46: equipment on the dashboards. */
export const equipmentDashboardSource: DashboardSource = {
  module: 'equipment',
  permission: VIEW,
  figures: (input) => {
    const where = onProjects(input);
    if (!where) return null;
    const filters = equipmentFilters(input.today);
    return {
      statement: input.db
        .select({
          projectId: equipmentAssignment.projectId,
          unavailable_equipment: countIf(filters.unavailable).as('unavailable'),
          overdue_equipment: countIf(filters.overdue).as('overdue'),
        })
        .from(equipmentAssignment)
        .innerJoin(equipment, eq(equipment.id, equipmentAssignment.equipmentId))
        .where(where)
        .groupBy(equipmentAssignment.projectId),
      read: (rows) =>
        rows.map((row) => figuresRow(row, ['unavailable_equipment', 'overdue_equipment'])),
    };
  },
  upcoming: (input) => {
    const where = onProjects(input);
    if (!where) return [];
    const { first, last } = upcomingDays(input);
    return [
      {
        statement: input.db
          .select({
            id: equipmentCertificate.id,
            equipmentId: sql<string>`${equipment.id}`.as('equipment'),
            code: equipment.code,
            name: equipment.name,
            type: equipmentCertificate.type,
            typeName: equipmentCertificate.typeName,
            expiresOn: equipmentCertificate.expiresOn,
          })
          .from(equipmentAssignment)
          .innerJoin(equipment, eq(equipment.id, equipmentAssignment.equipmentId))
          .innerJoin(equipmentCertificate, eq(equipmentCertificate.equipmentId, equipment.id))
          .where(
            and(
              where,
              isNull(equipmentCertificate.voidedAt),
              isNull(equipmentCertificate.replacedAt),
              sql`${equipmentCertificate.expiresOn} between ${first} and ${last}`,
            ),
          )
          .orderBy(asc(equipmentCertificate.expiresOn), asc(equipment.code))
          .limit(WAITING_LIMIT),
        read: (rows) =>
          rows.map((row) => ({
            kind: 'equipment_certificate',
            id: String(row.id),
            date: String(row.expiresOn),
            at: null,
            reference: String(row.code),
            title: { en: String(row.name), ar: String(row.name) },
            record: {
              kind: 'equipment',
              type: String(row.type),
              name: row.typeName as string | null,
            },
            path: `equipment/${String(row.equipmentId)}`,
          })),
      },
    ];
  },
};
