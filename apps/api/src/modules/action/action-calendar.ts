import { sql } from 'drizzle-orm';

import { type CalendarSource, inProjects, stateAfter } from '../../platform/calendar';
import { numbered, typed } from '../../platform/dashboard';
import { actionSearchSource } from './action-search';
import { action } from './action.schema';

/** US-118: the due date, until the action is verified. */
export const actionCalendarSource: CalendarSource = {
  kind: 'action_due',
  rows: (input) => {
    const seen = inProjects(
      input,
      { companyId: sql`${action.companyId}`, projectId: sql`${action.projectId}` },
      actionSearchSource.visible(input.viewer),
    );
    if (!seen) return null;
    const { userId } = input.viewer;
    return {
      from: sql`${action}`,
      where: [
        ...seen,
        sql`${action.voidedAt} is null and ${action.status} in ('open', 'in_progress', 'completed')`,
        input.mine
          ? sql`(${action.ownerId} = ${userId} or exists (
              select 1 from action_collaborator c
              where c.action_id = ${action.id} and c.user_id = ${userId} and c.removed_at is null))`
          : undefined,
      ],
      on: { day: sql`${action.dueOn}` },
      id: sql`${action.id}`,
      projectId: sql`${action.projectId}`,
      order: sql`${action.number}`,
      select: {
        number: sql`${action.number}`,
        status: sql`${action.status}`,
        title: sql`${action.title}`,
      },
      read: (row) => ({
        reference: numbered('ACT', row.number),
        title: typed(row.title),
        state: row.status === 'completed' ? 'done' : stateAfter(row.date, input.today, 'overdue'),
        path: `actions/${String(row.id)}`,
      }),
    };
  },
};
