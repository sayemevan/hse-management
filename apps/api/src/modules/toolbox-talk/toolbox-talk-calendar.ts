import { sql } from 'drizzle-orm';

import { type CalendarSource, inProjects, stateAfter } from '../../platform/calendar';
import { numbered } from '../../platform/dashboard';
import { toolboxTalkSearchSource } from './toolbox-talk-search';
import { toolboxTalk } from './toolbox-talk.schema';

/** US-118: the day and time of the talk. */
export const toolboxTalkCalendarSource: CalendarSource = {
  kind: 'toolbox_talk',
  rows: (input) => {
    const seen = inProjects(
      input,
      { companyId: sql`${toolboxTalk.companyId}`, projectId: sql`${toolboxTalk.projectId}` },
      toolboxTalkSearchSource.visible(input.viewer),
    );
    if (!seen) return null;
    return {
      from: sql`${toolboxTalk}`,
      where: [
        ...seen,
        sql`${toolboxTalk.cancelledAt} is null`,
        input.mine ? sql`${toolboxTalk.conductorId} = ${input.viewer.userId}` : undefined,
      ],
      on: {
        day: sql`${toolboxTalk.talkDate}`,
        at: sql`${toolboxTalk.startsAt}`,
        until: sql`(${toolboxTalk.startsAt} + ${toolboxTalk.durationMinutes} * 60000)`,
      },
      id: sql`${toolboxTalk.id}`,
      projectId: sql`${toolboxTalk.projectId}`,
      order: sql`${toolboxTalk.number}`,
      select: {
        number: sql`${toolboxTalk.number}`,
        status: sql`${toolboxTalk.status}`,
        titleEn: sql`json_extract(${toolboxTalk.topicTitle}, '$.en')`,
        titleAr: sql`json_extract(${toolboxTalk.topicTitle}, '$.ar')`,
      },
      read: (row) => ({
        reference: numbered('TBT', row.number),
        title: { en: row.titleEn as string | null, ar: row.titleAr as string | null },
        state: row.status === 'completed' ? 'done' : stateAfter(row.date, input.today, 'overdue'),
        path: `toolbox-talks/${String(row.id)}`,
      }),
    };
  },
};
