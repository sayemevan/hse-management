import { and, asc, eq, isNull, sql } from 'drizzle-orm';

import {
  type DashboardSource,
  dayOf,
  numbered,
  seenRows,
  typed,
  upcomingDays,
  WAITING_LIMIT,
} from '../../platform/dashboard';
import { drillVisibility, emergencyAccess } from './emergency-context';
import { emergencyDrill } from './emergency.schema';

const VIEW = 'projects.emergency.view';

/** PLT-46: planned drills, only for those who see them in the drill list (T-151, US-065 FR-3). */
export const drillDashboardSource: DashboardSource = {
  module: 'emergency',
  permission: VIEW,
  upcoming: (input) => {
    const seen = seenRows(input, emergencyDrill.projectId, VIEW, (granted) =>
      drillVisibility(emergencyAccess(granted)),
    );
    if (!seen) return [];
    const { end } = upcomingDays(input);
    return [
      {
        statement: input.db
          .select({
            id: emergencyDrill.id,
            number: emergencyDrill.number,
            title: emergencyDrill.title,
            plannedAt: sql<number>`${emergencyDrill.plannedAt}`.as('planned'),
          })
          .from(emergencyDrill)
          .where(
            and(
              eq(emergencyDrill.companyId, input.viewer.companyId),
              eq(emergencyDrill.status, 'planned'),
              isNull(emergencyDrill.cancelledAt),
              sql`${emergencyDrill.plannedAt} >= ${input.now} and ${emergencyDrill.plannedAt} < ${end}`,
              seen,
            ),
          )
          .orderBy(asc(emergencyDrill.plannedAt))
          .limit(WAITING_LIMIT),
        read: (rows) =>
          rows.map((row) => {
            const at = Number(row.plannedAt);
            return {
              kind: 'drill_planned',
              id: String(row.id),
              date: dayOf(input, at),
              at,
              reference: numbered('DRL', row.number),
              title: typed(row.title),
              record: null,
              path: `emergency/drills/${String(row.id)}`,
            };
          }),
      },
    ];
  },
};
