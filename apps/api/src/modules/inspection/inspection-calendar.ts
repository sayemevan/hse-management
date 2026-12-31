import { sql } from 'drizzle-orm';

import { type CalendarSource, inProjects } from '../../platform/calendar';
import { numbered } from '../../platform/dashboard';
import { inspectionSearchSource } from './inspection-search';
import { inspection, inspectionTemplate } from './inspection.schema';

/** US-118: on the planned day; without one, on the day inspected. */
export const inspectionCalendarSource: CalendarSource = {
  kind: 'inspection',
  rows: (input) => {
    const seen = inProjects(
      input,
      { companyId: sql`${inspection.companyId}`, projectId: sql`${inspection.projectId}` },
      inspectionSearchSource.visible(input.viewer),
    );
    if (!seen) return null;
    return {
      from: sql`${inspection} inner join ${inspectionTemplate} on ${inspectionTemplate.id} = ${inspection.templateId}`,
      where: [
        ...seen,
        sql`${inspection.cancelledAt} is null`,
        input.mine ? sql`${inspection.inspectorId} = ${input.viewer.userId}` : undefined,
      ],
      on: { day: sql`coalesce(${inspection.plannedOn}, ${inspection.inspectedOn})` },
      id: sql`${inspection.id}`,
      projectId: sql`${inspection.projectId}`,
      order: sql`${inspection.number}`,
      select: {
        number: sql`${inspection.number}`,
        status: sql`${inspection.status}`,
        plannedOn: sql`${inspection.plannedOn}`,
        nameEn: sql`${inspectionTemplate.nameEn}`,
        nameAr: sql`${inspectionTemplate.nameAr}`,
      },
      read: (row) => ({
        reference: numbered('INS', row.number),
        title: { en: row.nameEn as string | null, ar: row.nameAr as string | null },
        state:
          row.status !== 'draft' && row.status !== 'in_progress'
            ? 'done'
            : row.plannedOn && String(row.plannedOn) < input.today
              ? 'overdue'
              : null,
        path: `inspections/${String(row.id)}`,
      }),
    };
  },
};
