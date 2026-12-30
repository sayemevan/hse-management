import { sql } from 'drizzle-orm';

import { acrossProjects, type SearchSource } from '../../platform/search';
import { ownActions } from './action.repository';
import { action } from './action.schema';

/** PLT-44: actions, as their list shows them (T-65). */
export const actionSearchSource: SearchSource = {
  type: 'action',
  table: action,
  id: action.id,
  companyId: action.companyId,
  searchKey: action.searchKey,
  updatedAt: action.updatedAt,
  projectId: action.projectId,
  number: action.number,
  status: action.status,
  date: { column: action.dueOn, kind: 'day' },
  person: action.ownerId,
  visible: (viewer) =>
    acrossProjects(
      viewer,
      action.projectId,
      (granted) => granted.has('projects.actions.view') || ownActions(viewer.userId),
    ),
  ended: { condition: sql`${action.voidedAt} is not null`, as: sql`'voided'` },
  select: () => ({ title: action.title, status: action.status }),
  toResult: (row) => ({
    title: { en: row.title as string, ar: row.title as string },
    detail: null,
    status: row.status as string,
    path: `actions/${String(row.id)}`,
  }),
};
