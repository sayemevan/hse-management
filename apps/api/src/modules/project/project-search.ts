import { sql } from 'drizzle-orm';

import { acrossProjects, type SearchSource } from '../../platform/search';
import { project } from './project.schema';

/** PLT-44: projects by code, name and client; archived ones too, marked (O-321). */
export const projectSearchSource: SearchSource = {
  type: 'project',
  table: project,
  id: project.id,
  companyId: project.companyId,
  searchKey: project.searchKey,
  updatedAt: project.updatedAt,
  projectId: project.id,
  code: sql`lower(${project.code})`,
  status: project.status,
  visible: (viewer) => acrossProjects(viewer, project.id, () => true),
  select: () => ({
    code: project.code,
    name: project.name,
    client: project.clientName,
    status: project.status,
  }),
  toResult: (row) => ({
    title: { en: row.name as string, ar: row.name as string },
    detail: row.client as string,
    status: row.status as string,
    reference: row.code as string,
    path: `/projects/${String(row.id)}`,
  }),
};
