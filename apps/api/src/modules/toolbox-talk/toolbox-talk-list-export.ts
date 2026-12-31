import { localized, toolboxTalkReference } from '@hse/shared';
import { and, eq, sql } from 'drizzle-orm';

import {
  exportWords,
  forIds,
  inOrder,
  listExport,
  listReader,
} from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { companyUserName, userNames } from '../identity';
import { placeName, placeNames } from '../project';
import { toolboxTalk, toolboxTalkAttendee, toolboxTalkTopic } from './toolbox-talk.schema';
import { toolboxTalkRows } from './toolbox-talk.service';

/** US-070: the talks of a project with how many attended, never who. */
export const toolboxTalkListExport = listExport('toolbox_talks.list', {
  title: 'talkList',
  table: toolboxTalk,
  id: toolboxTalk.id,
  rows: (input) => toolboxTalkRows(input.filters, listReader(input)),
  filters: async (input) => {
    const { filters, db, company, language } = input;
    const { filterOf, filter, on, typed, days, say } = exportWords(input);
    const [topic, person, place] = await Promise.all([
      filters.topic
        ? db
            .select({ title: toolboxTalkTopic.title })
            .from(toolboxTalkTopic)
            .where(
              and(eq(toolboxTalkTopic.id, filters.topic), eq(toolboxTalkTopic.companyId, company.id)),
            )
            .get()
        : undefined,
      companyUserName(db, company.id, filters.conductor),
      placeName(db, company.id, input.projects[0]?.id, filters.place),
    ]);
    return [
      filterOf('view', 'talkFilter', filters.filter),
      filter('topic', topic && localized(topic.title, language), filters.topic !== undefined),
      filterOf('category', 'talkCategory', filters.category),
      filter('conductor', person, filters.conductor !== undefined),
      // The name would tell more than this person may read of the workforce.
      filter('attendee', say('usedNotNamed'), filters.attendee !== undefined),
      filter('place', place, filters.place !== undefined),
      days('dates', filters.from, filters.to),
      on('onlyMine', filters.mine),
      on('withCancelled', filters.all),
      typed('search', filters.search),
    ];
  },
  cells: async (input, ids) => {
    const { db, company, language } = input;
    const { column, label } = exportWords(input);
    const [rows, counts] = await Promise.all([
      inOrder(ids, (group) =>
        db
          .select({
            id: toolboxTalk.id,
            number: toolboxTalk.number,
            projectId: toolboxTalk.projectId,
            topic: toolboxTalk.topicTitle,
            category: toolboxTalk.category,
            talkDate: toolboxTalk.talkDate,
            startsAt: toolboxTalk.startsAt,
            conductorId: toolboxTalk.conductorId,
            status: toolboxTalk.status,
            cancelledAt: toolboxTalk.cancelledAt,
            areaId: toolboxTalk.areaId,
            locationId: toolboxTalk.locationId,
            workZoneId: toolboxTalk.workZoneId,
          })
          .from(toolboxTalk)
          .where(inJson(toolboxTalk.id, group))
          .all(),
      ),
      forIds(ids, (group) =>
        db
          .select({ talkId: toolboxTalkAttendee.talkId, n: sql<number>`count(*)` })
          .from(toolboxTalkAttendee)
          .where(
            and(
              inJson(toolboxTalkAttendee.talkId, group),
              eq(toolboxTalkAttendee.attendance, 'present'),
            ),
          )
          .groupBy(toolboxTalkAttendee.talkId)
          .all(),
      ),
    ]);
    const [people, placeOf] = await Promise.all([
      userNames(
        db,
        rows.map(({ conductorId }) => conductorId),
      ),
      placeNames(db, company.id, rows),
    ]);
    const attended = new Map(counts.map(({ talkId, n }) => [talkId, n]));
    const code = input.projects[0]?.code ?? '';
    return {
      columns: [
        column('reference', 'reference'),
        column('topic'),
        column('category', 'status'),
        column('starts', 'datetime'),
        column('place'),
        column('conductor'),
        column('attendees', 'number'),
        column('status', 'status'),
      ],
      rows: rows.map((row) => [
        toolboxTalkReference(code, row.number),
        localized(row.topic, language),
        row.category && label('talkCategory', row.category),
        row.startsAt.getTime(),
        placeOf(row),
        people.get(row.conductorId) ?? null,
        attended.get(row.id) ?? 0,
        row.cancelledAt
          ? label('inspectionStatus', 'cancelled')
          : label('talkStatus', row.status),
      ]),
    };
  },
});
