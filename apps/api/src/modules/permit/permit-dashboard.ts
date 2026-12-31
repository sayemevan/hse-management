import { and, asc, eq, sql } from 'drizzle-orm';
import { zonedDayStart } from '@hse/shared';

import {
  type DashboardSource,
  dayOf,
  figuresOf,
  numbered,
  seenRows,
  totalOfAll,
  typed,
  upcomingDays,
  WAITING_LIMIT,
  waitingOf,
} from '../../platform/dashboard';
import { inJson } from '../../platform/search';
import { standingPermits } from './permit-calendar';
import { permit } from './permit.schema';
import { permitFilter, permitsToSign, permitVisibility } from './permit.service';

const VIEW = 'projects.permits.view';
const columns = {
  id: permit.id,
  projectId: permit.projectId,
  number: permit.number,
  description: permit.description,
  startsAt: sql<number | null>`${permit.startsAt}`.as('starts'),
  endsAt: sql<number>`${permit.endsAt}`.as('ends'),
};

/** PLT-46: permits on the dashboards. */
export const permitDashboardSource: DashboardSource = {
  module: 'permits',
  permission: VIEW,
  figures: (input) => {
    const time = { now: input.now, dayStart: zonedDayStart(input.today, input.timeZone) };
    return figuresOf(
      input,
      permit,
      permit,
      seenRows(input, permit.projectId, VIEW, (granted) =>
        permitVisibility(input.viewer.userId, granted),
      ),
      {
        permits_in_force: permitFilter('in_force', time),
        permits_pending: permitFilter('pending', time),
        expired_permits: permitFilter('expired_open', time),
      },
    );
  },
  waiting: (input) => {
    const { db, viewer, projectIds } = input;
    const mine = permitsToSign(viewer);
    if (!mine || projectIds.length === 0) return [];
    return [
      waitingOf(
        'permit_sign',
        db
          .select({ ...columns, total: totalOfAll() })
          .from(permit)
          .where(and(eq(permit.companyId, viewer.companyId), inJson(permit.projectId, projectIds), mine))
          .orderBy(asc(permit.startsAt), asc(permit.number))
          .limit(WAITING_LIMIT),
        (row) => ({
          id: String(row.id),
          projectId: String(row.projectId),
          reference: numbered('PTW', row.number),
          title: typed(row.description),
          dueOn: null,
          at: row.startsAt as number | null,
          path: `permits/${String(row.id)}`,
        }),
      ),
    ];
  },
  upcoming: (input) => {
    const seen = seenRows(input, permit.projectId, VIEW, (granted) =>
      permitVisibility(input.viewer.userId, granted),
    );
    if (!seen) return [];
    const { end } = upcomingDays(input);
    return [
      {
        statement: input.db
          .select(columns)
          .from(permit)
          .where(
            and(
              eq(permit.companyId, input.viewer.companyId),
              eq(permit.status, 'active'),
              standingPermits(),
              sql`${permit.endsAt} > ${input.now} and ${permit.endsAt} < ${end}`,
              seen,
            ),
          )
          .orderBy(asc(permit.endsAt))
          .limit(WAITING_LIMIT),
        read: (rows) =>
          rows.map((row) => {
            const at = Number(row.endsAt);
            return {
              kind: 'permit_ending',
              id: String(row.id),
              date: dayOf(input, at),
              at,
              reference: numbered('PTW', row.number),
              title: typed(row.description),
              record: null,
              path: `permits/${String(row.id)}`,
            };
          }),
      },
    ];
  },
};
