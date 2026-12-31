import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';

import {
  type DashboardSource,
  numbered,
  totalOfAll,
  WAITING_LIMIT,
  waitingOf,
} from '../../platform/dashboard';
import { inJson } from '../../platform/search';
import { toolboxTalk } from './toolbox-talk.schema';

/** PLT-46: the talks a person conducts today. */
export const toolboxTalkDashboardSource: DashboardSource = {
  module: 'toolbox_talks',
  permission: 'projects.toolbox_talks.view',
  waiting: ({ db, viewer, today, projectIds }) =>
    projectIds.length === 0
      ? []
      : [
          waitingOf(
            'toolbox_talk',
            db
              .select({
                id: toolboxTalk.id,
                projectId: toolboxTalk.projectId,
                number: toolboxTalk.number,
                titleEn: sql<string | null>`json_extract(${toolboxTalk.topicTitle}, '$.en')`.as('title_en'),
                titleAr: sql<string | null>`json_extract(${toolboxTalk.topicTitle}, '$.ar')`.as('title_ar'),
                startsAt: sql<number>`${toolboxTalk.startsAt}`.as('starts'),
                total: totalOfAll(),
              })
              .from(toolboxTalk)
              .where(
                and(
                  eq(toolboxTalk.companyId, viewer.companyId),
                  eq(toolboxTalk.conductorId, viewer.userId),
                  eq(toolboxTalk.talkDate, today),
                  inArray(toolboxTalk.status, ['draft', 'in_progress']),
                  isNull(toolboxTalk.cancelledAt),
                  inJson(toolboxTalk.projectId, projectIds),
                ),
              )
              .orderBy(asc(toolboxTalk.startsAt))
              .limit(WAITING_LIMIT),
            (row) => ({
              id: String(row.id),
              projectId: String(row.projectId),
              reference: numbered('TBT', row.number),
              title: { en: row.titleEn as string | null, ar: row.titleAr as string | null },
              dueOn: today,
              at: Number(row.startsAt),
              path: `toolbox-talks/${String(row.id)}`,
            }),
          ),
        ],
};
