import { sql } from 'drizzle-orm';

import { acrossProjects, type SearchSource } from '../../platform/search';
import { inspection } from './inspection.schema';
import { inspectionVisibility } from './inspection.service';

/** PLT-44: inspections, by the template's name in both languages and the subject. */
export const inspectionSearchSource: SearchSource = {
  type: 'inspection',
  table: inspection,
  id: inspection.id,
  companyId: inspection.companyId,
  searchKey: inspection.searchKey,
  updatedAt: inspection.updatedAt,
  projectId: inspection.projectId,
  number: inspection.number,
  status: inspection.status,
  date: {
    column: sql`coalesce(${inspection.inspectedOn}, ${inspection.plannedOn})`,
    kind: 'day',
  },
  person: inspection.inspectorId,
  visible: (viewer) =>
    acrossProjects(
      viewer,
      inspection.projectId,
      (granted) => inspectionVisibility(viewer.userId, granted) ?? true,
    ),
  ended: { condition: sql`${inspection.cancelledAt} is not null`, as: sql`'cancelled'` },
  select: () => ({
    nameEn: sql`(select t.name_en from inspection_template t where t.id = inspection.template_id)`,
    nameAr: sql`(select t.name_ar from inspection_template t where t.id = inspection.template_id)`,
    subject: inspection.subjectLabel,
    status: inspection.status,
  }),
  toResult: (row) => ({
    title: { en: row.nameEn as string | null, ar: row.nameAr as string | null },
    detail: row.subject as string | null,
    status: row.status as string,
    path: `inspections/${String(row.id)}`,
  }),
};
