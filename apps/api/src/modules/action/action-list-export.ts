import { and } from 'drizzle-orm';

import { exportWords, inOrder, listExport, listReader } from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { companyUserName, PermissionResolver } from '../identity';
import { placeName } from '../project';
import { actionCells, registerRows } from './action-list-reports';
import { actionRows } from './action.repository';
import { action } from './action.schema';
import { actionFilters, ownersWithoutAccess } from './action.service';

/** US-070: the actions of a project, as its list shows them to this person. */
export const actionListExport = listExport('actions.list', {
  title: 'actionList',
  table: action,
  id: action.id,
  rows: async (input) => {
    const { company, projectId, userId, granted, today } = listReader(input);
    const without = input.filters.noAccess
      ? await ownersWithoutAccess(
          input.db,
          new PermissionResolver(input.db, input.clock),
          company.id,
          projectId,
        )
      : undefined;
    return actionRows(
      company.id,
      projectId,
      granted.has('projects.actions.view') ? { all: true } : { all: false, userId },
      actionFilters(input.filters, without),
      today,
    );
  },
  filters: async (input) => {
    const { filters, db, company } = input;
    const { filterOf, filter, on, typed, label, say } = exportWords(input);
    const [person, place] = await Promise.all([
      companyUserName(db, company.id, filters.owner),
      placeName(db, company.id, input.projects[0]?.id, filters.place),
    ]);
    return [
      filters.status.length > 0
        ? filterOf('status', 'actionListStatus', filters.status.join(','))
        : // What the list shows when nothing is chosen.
          filter('status', say('viewNotClosed'), !filters.voided),
      filterOf('due', 'dueState', filters.due.join(',')),
      filterOf('priority', 'severity', filters.priority.join(',')),
      filterOf('type', 'actionType', filters.type.join(',')),
      filterOf('source', 'actionSource', filters.source),
      filter('topic', label('actionSource', filters.topic ?? ''), filters.topic !== undefined),
      filter('owner', person, filters.owner !== undefined),
      filter('place', place, filters.place !== undefined),
      on('ownerNoAccess', filters.noAccess),
      on('withVoided', filters.voided),
      typed('search', filters.search),
    ];
  },
  cells: async (input, ids) => {
    const { column, say } = exportWords(input);
    const rows = await inOrder(ids, (group) =>
      registerRows(input.db).where(and(inJson(action.id, group))).all(),
    );
    const cells = await actionCells(input, rows);
    if (!input.filters.voided) return cells;
    return {
      columns: [...cells.columns, column('voided', 'status')],
      rows: cells.rows.map((row, index) => [...row, rows[index]?.voidedAt ? say('yes') : null]),
    };
  },
});
