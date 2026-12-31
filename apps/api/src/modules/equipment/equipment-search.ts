import { sql, type SQL } from 'drizzle-orm';

import { acrossProjects, inJson, type SearchSource, type SearchViewer } from '../../platform/search';
import { equipment } from './equipment.schema';

const onProjectColumn = sql.raw('a.project_id');

/** The current assignments this reader may see, narrowed to some projects. */
export function assigned(viewer: SearchViewer, projectIds?: readonly string[]): SQL | null {
  const allowed = viewer.company.has('equipment.manage')
    ? sql`1`
    : acrossProjects(viewer, onProjectColumn, (granted) => granted.has('projects.equipment.view'));
  if (!allowed) return null;
  const chosen = projectIds ? sql` and ${inJson(onProjectColumn, projectIds)}` : sql``;
  return sql`from equipment_assignment a where a.equipment_id = equipment.id
    and a.from_on <= ${viewer.today} and (a.to_on is null or a.to_on >= ${viewer.today})
    and ${allowed}${chosen}`;
}

/** PLT-44: the company register, or the equipment now on the reader's projects. */
export const equipmentSearchSource: SearchSource = {
  type: 'equipment',
  table: equipment,
  id: equipment.id,
  companyId: equipment.companyId,
  searchKey: equipment.searchKey,
  updatedAt: equipment.updatedAt,
  projectId: null,
  code: equipment.codeKey,
  visible: (viewer) => {
    if (viewer.company.has('equipment.manage')) return sql`1`;
    const mine = assigned(viewer);
    return mine && sql`exists (select 1 ${mine})`;
  },
  ended: { condition: sql`${equipment.retiredAt} is not null`, as: sql`'retired'` },
  inProjects: (projectIds, viewer) => {
    const there = assigned(viewer, projectIds);
    return there ? sql`exists (select 1 ${there})` : sql`0`;
  },
  select: (viewer) => ({
    code: equipment.code,
    name: equipment.name,
    serial: equipment.serial,
    onProject: sql`(select a.project_id ${assigned(viewer) ?? sql`from equipment_assignment a where 0`} order by a.from_on desc limit 1)`,
    register: viewer.company.has('equipment.manage') ? sql`1` : sql`0`,
  }),
  toResult: (row) => {
    const projectId = row.onProject as string | null;
    return {
      title: { en: row.name as string, ar: row.name as string },
      detail: row.serial as string | null,
      reference: row.code as string,
      projectId,
      path:
        row.register === 1 || !projectId
          ? `/equipment/${String(row.id)}`
          : `/projects/${projectId}/equipment/${String(row.id)}`,
    };
  },
};
