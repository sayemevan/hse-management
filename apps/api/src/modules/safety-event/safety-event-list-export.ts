import { localized } from '@hse/shared';
import { and, eq } from 'drizzle-orm';

import { exportWords, inOrder, listExport, listReader } from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { companyUserName } from '../identity';
import { placeName } from '../project';
import { eventCells, registerRows } from './safety-event-list-reports';
import { safetyEvent, safetyEventType } from './safety-event.schema';
import { safetyEventRows } from './safety-event.service';

/** US-070: the events of a project, as its list shows them. No people, injuries or witnesses. */
export const safetyEventListExport = listExport('safety_events.list', {
  title: 'eventList',
  table: safetyEvent,
  id: safetyEvent.id,
  rows: (input) => safetyEventRows(input.filters, listReader(input)),
  filters: async (input) => {
    const { filters, db, company, language } = input;
    const { filterOf, filter, on, typed, days } = exportWords(input);
    const [type, person, place] = await Promise.all([
      filters.type
        ? db
            .select({ en: safetyEventType.nameEn, ar: safetyEventType.nameAr })
            .from(safetyEventType)
            .where(
              and(eq(safetyEventType.id, filters.type), eq(safetyEventType.companyId, company.id)),
            )
            .get()
        : undefined,
      companyUserName(db, company.id, filters.reporter),
      placeName(db, company.id, input.projects[0]?.id, filters.place),
    ]);
    return [
      filterOf('view', 'eventFilter', filters.filter),
      filterOf('status', 'eventStatus', filters.status),
      filterOf('family', 'eventFamily', filters.family),
      filter('eventType', type && localized(type, language), filters.type !== undefined),
      filterOf('severity', 'severity', filters.severity),
      filterOf('environmental', 'environment', filters.environment),
      days('occurred', filters.from, filters.to),
      filter('reportedBy', person, filters.reporter !== undefined),
      filter('place', place, filters.place !== undefined),
      on('withVoided', filters.voided),
      typed('search', filters.search),
    ];
  },
  cells: async (input, ids) => {
    const { column, say } = exportWords(input);
    const rows = await inOrder(ids, (group) =>
      registerRows(input.db, input.viewer.today).where(inJson(safetyEvent.id, group)).all(),
    );
    const cells = await eventCells(input, rows);
    if (!input.filters.voided) return cells;
    return {
      columns: [...cells.columns, column('voided', 'status')],
      rows: cells.rows.map((row, index) => [...row, rows[index]?.voidedAt ? say('yes') : null]),
    };
  },
});
