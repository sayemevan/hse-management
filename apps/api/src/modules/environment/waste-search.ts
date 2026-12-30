import { sql } from 'drizzle-orm';

import { acrossProjects, type SearchSource } from '../../platform/search';
import { wasteRecord } from './environment.schema';

/** PLT-44: waste records by collector, destination and document number. */
export const wasteSearchSource: SearchSource = {
  type: 'waste',
  table: wasteRecord,
  id: wasteRecord.id,
  companyId: wasteRecord.companyId,
  searchKey: wasteRecord.searchKey,
  updatedAt: wasteRecord.updatedAt,
  projectId: wasteRecord.projectId,
  number: wasteRecord.number,
  date: { column: wasteRecord.collectedOn, kind: 'day' },
  visible: (viewer) =>
    acrossProjects(viewer, wasteRecord.projectId, (granted) => granted.has('projects.waste.view')),
  ended: { condition: sql`${wasteRecord.voidedAt} is not null`, as: sql`'voided'` },
  select: () => ({
    typeEn: wasteRecord.typeNameEn,
    typeAr: wasteRecord.typeNameAr,
    collector: wasteRecord.collector,
    destination: wasteRecord.destination,
    documentNumber: wasteRecord.documentNumber,
  }),
  toResult: (row) => ({
    title: { en: row.typeEn as string | null, ar: row.typeAr as string | null },
    detail:
      [row.collector, row.destination, row.documentNumber].filter(Boolean).join(' · ') || null,
    path: `environment/waste/${String(row.id)}`,
  }),
};
