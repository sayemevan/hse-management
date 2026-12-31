import { permitText } from '@hse/shared';
import { and, eq } from 'drizzle-orm';

import { exportWords, inOrder, listExport, listReader } from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { placeName } from '../project';
import { permitCells, registerRows } from './permit-list-reports';
import { permit, permitTemplate } from './permit.schema';
import { permitRows } from './permit.service';

/** US-070: the permits of a project, as its register shows them to this person. */
export const permitListExport = listExport('permits.list', {
  title: 'permitList',
  table: permit,
  id: permit.id,
  rows: (input) => permitRows(input.filters, listReader(input)),
  filters: async (input) => {
    const { filters, db, company, language } = input;
    const { filterOf, filter, on, typed, days, say } = exportWords(input);
    const [template, place] = await Promise.all([
      filters.template
        ? db
            .select({ en: permitTemplate.nameEn, ar: permitTemplate.nameAr })
            .from(permitTemplate)
            .where(
              and(eq(permitTemplate.id, filters.template), eq(permitTemplate.companyId, company.id)),
            )
            .get()
        : undefined,
      placeName(db, company.id, input.projects[0]?.id, filters.place),
    ]);
    return [
      filterOf('view', 'permitFilter', filters.filter),
      // What the register shows when nothing is chosen.
      filter('view', say('viewCurrentPermits'), !filters.filter && !filters.all),
      filterOf('category', 'permitCategory', filters.category),
      filter('template', template && permitText(template, language), filters.template !== undefined),
      filter('place', place, filters.place !== undefined),
      days('dates', filters.date, filters.date),
      days('dates', filters.from, filters.to),
      on('onlyMine', filters.mine),
      on('withOlder', filters.all),
      typed('search', filters.search),
    ];
  },
  cells: async (input, ids) =>
    permitCells(
      input,
      await inOrder(ids, (group) =>
        registerRows(input.db).where(inJson(permit.id, group)).all(),
      ),
    ),
});
