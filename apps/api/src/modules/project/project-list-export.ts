import { type ListExportFilters } from '@hse/shared';

import { exportWords, inOrder, listExport, type ReportInput } from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { projectRows } from './project.repository';
import { project } from './project.schema';

type Input = ReportInput<ListExportFilters<'projects.list'>>;

/** US-070: the projects of the list where this person may make reports. */
export const projectListExport = listExport('projects.list', {
  title: 'projectList',
  table: project,
  id: project.id,
  rows: ({ company, projects, filters }: Input) =>
    projectRows(company.id, {
      projectIds: projects.map(({ id }) => id),
      statuses: filters.status,
      ...(filters.search ? { search: filters.search } : {}),
      ...(filters.client ? { client: filters.client } : {}),
      ...(filters.startFrom ? { startFrom: filters.startFrom } : {}),
      ...(filters.startTo ? { startTo: filters.startTo } : {}),
      ...(filters.endFrom ? { endFrom: filters.endFrom } : {}),
      ...(filters.endTo ? { endTo: filters.endTo } : {}),
    }),
  filters: (input) => {
    const { filters } = input;
    const { filterOf, filter, typed, days, say } = exportWords(input);
    return Promise.resolve([
      filters.status.length > 0
        ? filterOf('status', 'projectStatus', filters.status.join(','))
        : filter('status', say('viewNotArchived')),
      typed('client', filters.client),
      days('startsOn', filters.startFrom, filters.startTo),
      days('endsOn', filters.endFrom, filters.endTo),
      typed('search', filters.search),
    ]);
  },
  cells: async (input, ids) => {
    const { column, label } = exportWords(input);
    const rows = await inOrder(ids, (group) =>
      input.db
        .select({
          id: project.id,
          code: project.code,
          name: project.name,
          client: project.clientName,
          city: project.city,
          status: project.status,
          startDate: project.startDate,
          endDate: project.expectedEndDate,
        })
        .from(project)
        .where(inJson(project.id, group))
        .all(),
    );
    return {
      columns: [
        column('code', 'reference'),
        column('name'),
        column('client'),
        column('city'),
        column('status', 'status'),
        column('startDate', 'date'),
        column('endDate', 'date'),
      ],
      rows: rows.map((row) => [
        row.code,
        row.name,
        row.client,
        row.city,
        label('projectStatus', row.status),
        row.startDate,
        row.endDate,
      ]),
    };
  },
});
