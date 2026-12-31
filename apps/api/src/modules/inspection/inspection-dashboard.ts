import { and, asc, eq, inArray, isNull, lte, sql } from 'drizzle-orm';

import {
  type DashboardSource,
  figuresOf,
  numbered,
  seenRows,
  totalOfAll,
  upcomingDays,
  WAITING_LIMIT,
  waitingOf,
} from '../../platform/dashboard';
import { inJson } from '../../platform/search';
import { inspection, inspectionTemplate } from './inspection.schema';
import { inspectionFilter, inspectionVisibility, waitsForApprover } from './inspection.service';

const VIEW = 'projects.inspections.view';
const columns = {
  id: inspection.id,
  projectId: inspection.projectId,
  number: inspection.number,
  plannedOn: inspection.plannedOn,
  nameEn: inspectionTemplate.nameEn,
  nameAr: inspectionTemplate.nameAr,
};
type Row = Record<string, unknown>;
const titleOf = (row: Row) => ({ en: row.nameEn as string | null, ar: row.nameAr as string | null });

/** PLT-46: inspections on the dashboards. */
export const inspectionDashboardSource: DashboardSource = {
  module: 'inspections',
  permission: VIEW,
  figures: (input) =>
    figuresOf(
      input,
      inspection,
      inspection,
      seenRows(input, inspection.projectId, VIEW, (granted) =>
        inspectionVisibility(input.viewer.userId, granted),
      ),
      {
        overdue_inspections: inspectionFilter('overdue', input.today),
        inspections_today: inspectionFilter('today', input.today),
        inspections_to_review: inspectionFilter('to_review', input.today),
      },
      isNull(inspection.cancelledAt),
    ),
  waiting: (input) => {
    const { db, viewer, today, projectIds } = input;
    if (projectIds.length === 0) return [];
    const base = and(eq(inspection.companyId, viewer.companyId), isNull(inspection.cancelledAt));
    const approve = seenRows(input, inspection.projectId, 'projects.inspections.approve');
    const from = () =>
      db
        .select({ ...columns, total: totalOfAll() })
        .from(inspection)
        .innerJoin(inspectionTemplate, eq(inspectionTemplate.id, inspection.templateId));
    const item = (row: Row) => ({
      id: String(row.id),
      projectId: String(row.projectId),
      reference: numbered('INS', row.number),
      title: titleOf(row),
      dueOn: row.plannedOn as string | null,
      at: null,
      path: `inspections/${String(row.id)}`,
    });
    return [
      waitingOf(
        'inspection_due',
        from()
          .where(
            and(
              base,
              eq(inspection.inspectorId, viewer.userId),
              inArray(inspection.status, ['draft', 'in_progress']),
              lte(inspection.plannedOn, today),
              inJson(inspection.projectId, projectIds),
            ),
          )
          .orderBy(asc(inspection.plannedOn), asc(inspection.number))
          .limit(WAITING_LIMIT),
        item,
      ),
      approve &&
        waitingOf(
          'inspection_review',
          from()
            .where(and(base, approve, waitsForApprover(viewer.userId)))
            .orderBy(asc(inspection.submittedAt))
            .limit(WAITING_LIMIT),
          (row) => ({ ...item(row), dueOn: null }),
        ),
    ];
  },
  upcoming: (input) => {
    const seen = seenRows(input, inspection.projectId, VIEW);
    if (!seen) return [];
    const { first, last } = upcomingDays(input);
    return [
      {
        statement: input.db
          .select(columns)
          .from(inspection)
          .innerJoin(inspectionTemplate, eq(inspectionTemplate.id, inspection.templateId))
          .where(
            and(
              eq(inspection.companyId, input.viewer.companyId),
              isNull(inspection.cancelledAt),
              inArray(inspection.status, ['draft', 'in_progress']),
              sql`${inspection.plannedOn} between ${first} and ${last}`,
              seen,
            ),
          )
          .orderBy(asc(inspection.plannedOn), asc(inspection.number))
          .limit(WAITING_LIMIT),
        read: (rows) =>
          rows.map((row) => ({
            kind: 'inspection_planned',
            id: String(row.id),
            date: String(row.plannedOn),
            at: null,
            reference: numbered('INS', row.number),
            title: titleOf(row),
            record: null,
            path: `inspections/${String(row.id)}`,
          })),
      },
    ];
  },
};
