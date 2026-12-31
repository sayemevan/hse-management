import { sql } from 'drizzle-orm';

import { type CalendarSource, inProjects, stateAfter } from '../../platform/calendar';
import { numbered, typed } from '../../platform/dashboard';
import { acrossProjects } from '../../platform/search';
import { drillSearchSource } from './drill-search';
import { emergencyAccess } from './emergency-context';
import { emergencyDrill, emergencyPlan } from './emergency.schema';

/** US-118: a drill at its planned time; after it, at the time held. */
export const drillCalendarSource: CalendarSource = {
  kind: 'drill',
  rows: (input) => {
    const seen = inProjects(
      input,
      { companyId: sql`${emergencyDrill.companyId}`, projectId: sql`${emergencyDrill.projectId}` },
      drillSearchSource.visible(input.viewer),
    );
    if (!seen) return null;
    const time = sql`coalesce(${emergencyDrill.heldAt}, ${emergencyDrill.plannedAt})`;
    return {
      from: sql`${emergencyDrill}`,
      where: [
        ...seen,
        sql`${emergencyDrill.cancelledAt} is null`,
        input.mine ? sql`${emergencyDrill.coordinatorId} = ${input.viewer.userId}` : undefined,
      ],
      on: { starts: time, ends: time },
      id: sql`${emergencyDrill.id}`,
      projectId: sql`${emergencyDrill.projectId}`,
      order: sql`${emergencyDrill.number}`,
      select: {
        number: sql`${emergencyDrill.number}`,
        status: sql`${emergencyDrill.status}`,
        title: sql`${emergencyDrill.title}`,
      },
      read: (row) => ({
        reference: numbered('DRL', row.number),
        title: typed(row.title),
        state:
          row.status !== 'planned' ? 'done' : Number(row.startsAt) < input.now ? 'overdue' : null,
        path: `emergency/drills/${String(row.id)}`,
      }),
    };
  },
};

/** US-118: the review date of the response plan in force. */
export const planReviewCalendarSource: CalendarSource = {
  kind: 'emergency_plan_review',
  rows: (input) => {
    if (input.mine) return null;
    const seen = inProjects(
      input,
      { companyId: sql`${emergencyPlan.companyId}`, projectId: sql`${emergencyPlan.projectId}` },
      acrossProjects(input.viewer, emergencyPlan.projectId, (granted) => emergencyAccess(granted).view),
    );
    if (!seen) return null;
    return {
      from: sql`${emergencyPlan}`,
      where: [...seen, sql`${emergencyPlan.status} = 'approved'`],
      on: { day: sql`${emergencyPlan.reviewOn}` },
      id: sql`${emergencyPlan.id}`,
      projectId: sql`${emergencyPlan.projectId}`,
      order: sql`${emergencyPlan.revision}`,
      read: (row) => ({
        reference: null,
        title: null,
        state: stateAfter(row.date, input.today, 'overdue'),
        path: 'emergency/plan',
      }),
    };
  },
};
