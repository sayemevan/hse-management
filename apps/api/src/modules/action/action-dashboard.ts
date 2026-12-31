import { and, asc, eq, inArray, isNull, lte, sql } from 'drizzle-orm';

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
  upcomingDays,
  WAITING_LIMIT,
  waitingOf,
} from '../../platform/dashboard';
import { inJson } from '../../platform/search';
import { ACTIVE, dueCondition, waitsForVerifier } from './action.repository';
import { action } from './action.schema';

const VIEW = 'projects.actions.view';
const columns = {
  id: action.id,
  projectId: action.projectId,
  number: action.number,
  title: action.title,
  dueOn: action.dueOn,
};
type Row = Record<string, unknown>;
const waiting = (row: Row) => ({
  id: String(row.id),
  projectId: String(row.projectId),
  reference: numbered('ACT', row.number),
  title: typed(row.title),
  dueOn: String(row.dueOn),
  at: null,
  path: `actions/${String(row.id)}`,
});

/** PLT-46: actions on the dashboards. Raised and closed are cut at the company's midnight. */
export const actionDashboardSource: DashboardSource = {
  module: 'actions',
  permission: VIEW,
  figures: (input) =>
    figuresOf(
      input,
      action,
      action,
      seenRows(input, action.projectId, VIEW),
      {
        overdue_actions: dueCondition('overdue', input.today),
        open_actions: inArray(action.status, ACTIVE),
      },
      isNull(action.voidedAt),
    ),
  waiting: (input) => {
    const { db, viewer, today, projectIds } = input;
    if (projectIds.length === 0) return [];
    const base = and(eq(action.companyId, viewer.companyId), isNull(action.voidedAt));
    const verify = seenRows(input, action.projectId, 'projects.actions.verify');
    return [
      waitingOf(
        'action_due',
        db
          .select({ ...columns, total: totalOfAll() })
          .from(action)
          .where(
            and(
              base,
              eq(action.ownerId, viewer.userId),
              inArray(action.status, ACTIVE),
              lte(action.dueOn, today),
              inJson(action.projectId, projectIds),
            ),
          )
          .orderBy(asc(action.dueOn), asc(action.number))
          .limit(WAITING_LIMIT),
        waiting,
      ),
      verify &&
        waitingOf(
          'action_verify',
          db
            .select({ ...columns, total: totalOfAll() })
            .from(action)
            .where(and(base, verify, waitsForVerifier(viewer.userId)))
            .orderBy(asc(action.completedAt))
            .limit(WAITING_LIMIT),
          // The due date was the owner's; checking it has none.
          (row) => ({ ...waiting(row), dueOn: null }),
        ),
    ];
  },
  upcoming: (input) => {
    const seen = seenRows(input, action.projectId, VIEW);
    if (!seen) return [];
    const { first, last } = upcomingDays(input);
    return [
      {
        statement: input.db
          .select(columns)
          .from(action)
          .where(
            and(
              eq(action.companyId, input.viewer.companyId),
              isNull(action.voidedAt),
              inArray(action.status, ACTIVE),
              sql`${action.dueOn} between ${first} and ${last}`,
              seen,
            ),
          )
          .orderBy(asc(action.dueOn), asc(action.number))
          .limit(WAITING_LIMIT),
        read: (rows) =>
          rows.map((row) => ({
            kind: 'action_due',
            id: String(row.id),
            date: String(row.dueOn),
            at: null,
            reference: numbered('ACT', row.number),
            title: typed(row.title),
            record: null,
            path: `actions/${String(row.id)}`,
          })),
      },
    ];
  },
  monthly: (input, range) => {
    const seen = seenRows(input, action.projectId, VIEW);
    if (!seen) return null;
    const { db, viewer } = input;
    const per = (series: 'raised' | 'closed') => {
      const column = series === 'raised' ? action.createdAt : action.closedAt;
      return db
        .select({
          series: sql<string>`${sql.raw(`'${series}'`)}`.as('series'),
          month: monthIndex(column, range).as('month'),
          n: sql<number>`count(*)`.as('n'),
        })
        .from(action)
        .where(
          and(eq(action.companyId, viewer.companyId), isNull(action.voidedAt), inRange(column, range), seen),
        )
        .groupBy(sql`2`);
    };
    return {
      statement: per('raised').unionAll(per('closed')),
      read: (rows) => monthlyCounts(rows, ['raised', 'closed'], range),
    };
  },
};
