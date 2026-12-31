import { addIsoDays, DASHBOARD_LIMITS, SAFETY_EVENT_FAMILIES } from '@hse/shared';
import { and, asc, eq, isNull, lte, ne, sql } from 'drizzle-orm';

import {
  type DashboardSource,
  figuresOf,
  inRange,
  monthIndex,
  monthlyCounts,
  numbered,
  seenRows,
  totalOfAll,
  typed,
  WAITING_LIMIT,
  waitingOf,
} from '../../platform/dashboard';
import { inJson } from '../../platform/search';
import { safetyEvent, safetyEventInvestigation } from './safety-event.schema';
import { safetyEventFilter } from './safety-event.service';

/** People who only see their own reports get no numbers (US-065): every figure needs `.view`. */
const VIEW = 'projects.safety_events.view';
const columns = {
  id: safetyEvent.id,
  projectId: safetyEvent.projectId,
  number: safetyEvent.number,
  title: safetyEvent.title,
};
type Row = Record<string, unknown>;
const item = (row: Row, dueOn: string | null) => ({
  id: String(row.id),
  projectId: String(row.projectId),
  reference: numbered('EVT', row.number),
  title: typed(row.title),
  dueOn,
  at: null,
  path: `safety-events/${String(row.id)}`,
});

/** PLT-46: safety events on the dashboards. */
export const safetyEventDashboardSource: DashboardSource = {
  module: 'safety_events',
  permission: VIEW,
  figures: (input) => {
    const open = safetyEventFilter('open', input.today);
    return figuresOf(
      input,
      safetyEvent,
      safetyEvent,
      seenRows(input, safetyEvent.projectId, VIEW),
      {
        critical_events: safetyEventFilter('critical_high', input.today),
        overdue_investigations: safetyEventFilter('overdue', input.today),
        open_hazards: and(open, eq(safetyEvent.family, 'hazard')),
        open_incidents: and(open, eq(safetyEvent.family, 'incident')),
      },
      isNull(safetyEvent.voidedAt),
    );
  },
  waiting: (input) => {
    const { db, viewer, today, projectIds } = input;
    if (projectIds.length === 0) return [];
    const base = and(eq(safetyEvent.companyId, viewer.companyId), isNull(safetyEvent.voidedAt));
    const manage = seenRows(input, safetyEvent.projectId, 'projects.safety_events.manage');
    return [
      waitingOf(
        'investigation',
        db
          .select({ ...columns, dueOn: safetyEventInvestigation.dueOn, total: totalOfAll() })
          .from(safetyEventInvestigation)
          .innerJoin(safetyEvent, eq(safetyEvent.id, safetyEventInvestigation.eventId))
          .where(
            and(
              base,
              eq(safetyEvent.status, 'under_investigation'),
              eq(safetyEventInvestigation.leadId, viewer.userId),
              isNull(safetyEventInvestigation.completedAt),
              lte(safetyEventInvestigation.dueOn, addIsoDays(today, DASHBOARD_LIMITS.investigationDays)),
              inJson(safetyEvent.projectId, projectIds),
            ),
          )
          .orderBy(asc(safetyEventInvestigation.dueOn))
          .limit(WAITING_LIMIT),
        (row) => item(row, String(row.dueOn)),
      ),
      manage &&
        waitingOf(
          'event_review',
          db
            .select({ ...columns, total: totalOfAll() })
            .from(safetyEvent)
            // O-159: reporters don't review their own event while someone else can.
            .where(
              and(
                base,
                manage,
                safetyEventFilter('to_review', today),
                ne(safetyEvent.reportedBy, viewer.userId),
              ),
            )
            .orderBy(
              sql`case coalesce(${safetyEvent.severity}, ${safetyEvent.reportedSeverity}) when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end`,
              asc(safetyEvent.occurredAt),
            )
            .limit(WAITING_LIMIT),
          (row) => item(row, null),
        ),
    ];
  },
  monthly: (input, range) => {
    const seen = seenRows(input, safetyEvent.projectId, VIEW);
    if (!seen) return null;
    return {
      statement: input.db
        .select({
          series: safetyEvent.family,
          month: monthIndex(safetyEvent.occurredAt, range).as('month'),
          n: sql<number>`count(*)`.as('n'),
        })
        .from(safetyEvent)
        .where(
          and(
            eq(safetyEvent.companyId, input.viewer.companyId),
            isNull(safetyEvent.voidedAt),
            inRange(safetyEvent.occurredAt, range),
            seen,
          ),
        )
        .groupBy(sql`1`, sql`2`),
      read: (rows) => monthlyCounts(rows, SAFETY_EVENT_FAMILIES, range),
    };
  },
};
