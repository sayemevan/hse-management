import { sql } from 'drizzle-orm';

import { type CalendarSource, inProjects, stateAfter } from '../../platform/calendar';
import { typed } from '../../platform/dashboard';
import { projectSearchSource } from './project-search';
import { project } from './project.schema';

/** US-118: the expected completion of the projects. */
export const projectCalendarSource: CalendarSource = {
  kind: 'project_end',
  rows: (input) => {
    if (input.mine) return null;
    const seen = inProjects(
      input,
      { companyId: sql`${project.companyId}`, projectId: sql`${project.id}` },
      projectSearchSource.visible(input.viewer),
    );
    if (!seen) return null;
    return {
      from: sql`${project}`,
      where: seen,
      on: { day: sql`${project.expectedEndDate}` },
      id: sql`${project.id}`,
      projectId: sql`${project.id}`,
      order: sql`${project.code}`,
      select: {
        code: sql`${project.code}`,
        name: sql`${project.name}`,
        status: sql`${project.status}`,
      },
      read: (row) => ({
        reference: String(row.code),
        title: typed(row.name),
        state: row.status === 'completed' ? 'done' : stateAfter(row.date, input.today, 'overdue'),
        path: '',
      }),
    };
  },
};
