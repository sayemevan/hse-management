import { localized, wasteReference } from '@hse/shared';
import { and, eq, sql } from 'drizzle-orm';

import { exportWords, inOrder, listExport, listReader } from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { placeNames } from '../project';
import { wasteRecord, wasteType } from './environment.schema';
import { PROOF_MISSING, wasteRows } from './waste.service';

/** US-070: the waste records of a project, as its list shows them. */
export const wasteListExport = listExport('waste.register', {
  title: 'wasteList',
  table: wasteRecord,
  id: wasteRecord.id,
  rows: (input) => wasteRows(input.filters, listReader(input)),
  filters: async (input) => {
    const { filters, db, company, language } = input;
    const { filterOf, filter, on, typed, days, say } = exportWords(input);
    const type = filters.type
      ? await db
          .select({ en: wasteType.nameEn, ar: wasteType.nameAr })
          .from(wasteType)
          .where(and(eq(wasteType.id, filters.type), eq(wasteType.companyId, company.id)))
          .get()
      : undefined;
    return [
      days('collectedOn', filters.from, filters.to),
      filter('wasteType', type && localized(type, language), filters.type !== undefined),
      filter('hazardous', say(filters.hazardous ? 'yes' : 'no'), filters.hazardous !== undefined),
      filterOf('treatment', 'wasteTreatment', filters.treatment),
      filter('proof', say('proofMissing'), filters.proof !== undefined),
      on('withVoided', filters.voided),
      typed('search', filters.search),
    ];
  },
  cells: async (input, ids) => {
    const { db, company, language } = input;
    const { column, label, say } = exportWords(input);
    const rows = await inOrder(ids, (group) =>
      db
        .select({
          id: wasteRecord.id,
          number: wasteRecord.number,
          projectId: wasteRecord.projectId,
          collectedOn: wasteRecord.collectedOn,
          en: wasteRecord.typeNameEn,
          ar: wasteRecord.typeNameAr,
          hazardous: wasteRecord.hazardous,
          quantity: wasteRecord.quantity,
          unit: wasteRecord.unit,
          collector: wasteRecord.collector,
          destination: wasteRecord.destination,
          treatment: wasteRecord.treatment,
          documentNumber: wasteRecord.documentNumber,
          proofMissing: sql<number>`${PROOF_MISSING}`,
          voidedAt: wasteRecord.voidedAt,
          areaId: wasteRecord.areaId,
          locationId: wasteRecord.locationId,
          workZoneId: wasteRecord.workZoneId,
        })
        .from(wasteRecord)
        .where(inJson(wasteRecord.id, group))
        .all(),
    );
    const placeOf = await placeNames(db, company.id, rows);
    const code = input.projects[0]?.code ?? '';
    const { voided } = input.filters;
    return {
      columns: [
        column('reference', 'reference'),
        column('collectedOn', 'date'),
        column('wasteType'),
        column('hazardous', 'status'),
        column('amount', 'number'),
        column('unit', 'status'),
        column('treatment', 'status'),
        column('collector'),
        column('destination'),
        column('documentNumber', 'reference'),
        column('place'),
        column('proof', 'status'),
        ...(voided ? [column('voided', 'status')] : []),
      ],
      rows: rows.map((row) => [
        wasteReference(code, row.number),
        row.collectedOn,
        localized(row, language),
        say(row.hazardous ? 'yes' : 'no'),
        row.quantity,
        label('wasteUnit', row.unit),
        label('wasteTreatment', row.treatment),
        row.collector,
        row.destination,
        row.documentNumber,
        placeOf(row),
        row.proofMissing ? say('proofMissing') : null,
        ...(voided ? [row.voidedAt ? say('yes') : null] : []),
      ]),
    };
  },
});
