import { sql } from 'drizzle-orm';

import { acrossProjects, type SearchSource } from '../../platform/search';
import { toolboxTalk } from './toolbox-talk.schema';
import { toolboxTalkVisibility } from './toolbox-talk.service';

/** PLT-44: toolbox talks by topic and crew, as their list shows them (T-120). */
export const toolboxTalkSearchSource: SearchSource = {
  type: 'toolbox_talk',
  table: toolboxTalk,
  id: toolboxTalk.id,
  companyId: toolboxTalk.companyId,
  searchKey: toolboxTalk.searchKey,
  updatedAt: toolboxTalk.updatedAt,
  projectId: toolboxTalk.projectId,
  number: toolboxTalk.number,
  status: toolboxTalk.status,
  date: { column: toolboxTalk.talkDate, kind: 'day' },
  person: toolboxTalk.conductorId,
  visible: (viewer) =>
    acrossProjects(viewer, toolboxTalk.projectId, (granted) =>
      toolboxTalkVisibility(viewer.userId, granted),
    ),
  ended: { condition: sql`${toolboxTalk.cancelledAt} is not null`, as: sql`'cancelled'` },
  select: () => ({
    topicEn: sql`json_extract(toolbox_talk.topic_title, '$.en')`,
    topicAr: sql`json_extract(toolbox_talk.topic_title, '$.ar')`,
    crew: toolboxTalk.crewText,
    status: toolboxTalk.status,
  }),
  toResult: (row) => ({
    title: { en: row.topicEn as string | null, ar: row.topicAr as string | null },
    detail: row.crew as string | null,
    status: row.status as string,
    path: `toolbox-talks/${String(row.id)}`,
  }),
};
