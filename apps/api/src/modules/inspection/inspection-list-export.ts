import { localized } from '@hse/shared';
import { and, eq } from 'drizzle-orm';

import {
  exportWords,
  inOrder,
  listExport,
  listReader,
  referenceOf,
} from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { companyUserName, userNames } from '../identity';
import { placeName, placeNames } from '../project';
import { inspection, inspectionCategory, inspectionTemplate } from './inspection.schema';
import { inspectionRows } from './inspection.service';

/** US-070: the inspections of a project, as its list shows them to this person. */
export const inspectionListExport = listExport('inspections.list', {
  title: 'inspectionList',
  table: inspection,
  id: inspection.id,
  rows: (input) => inspectionRows(input.filters, listReader(input)),
  filters: async (input) => {
    const { filters, db, company, language } = input;
    const { filterOf, filter, on, typed, days } = exportWords(input);
    const named = async (
      table: typeof inspectionTemplate | typeof inspectionCategory,
      id: string | undefined,
    ) => {
      const row = id
        ? await db
            .select({ en: table.nameEn, ar: table.nameAr })
            .from(table)
            .where(and(eq(table.id, id), eq(table.companyId, company.id)))
            .get()
        : undefined;
      return row ? localized(row, language) : null;
    };
    const subjectId = filters.subject?.split(':')[1];
    const [template, category, person, place, subject] = await Promise.all([
      named(inspectionTemplate, filters.template),
      named(inspectionCategory, filters.category),
      companyUserName(db, company.id, filters.inspector),
      placeName(db, company.id, input.projects[0]?.id, filters.place),
      subjectId
        ? db
            .select({ label: inspection.subjectLabel })
            .from(inspection)
            .where(
              and(
                eq(inspection.companyId, company.id),
                eq(inspection.projectId, input.projects[0]?.id ?? ''),
                eq(inspection.subjectId, subjectId),
              ),
            )
            .limit(1)
            .get()
        : undefined,
    ]);
    const mine = filters.filter === 'mine';
    return [
      filterOf('view', 'inspectionFilter', mine ? undefined : filters.filter),
      on('onlyMine', mine),
      filterOf('status', 'inspectionStatus', filters.status.join(',')),
      filter('template', template, filters.template !== undefined),
      filter('category', category, filters.category !== undefined),
      filter('subject', subject?.label, filters.subject !== undefined),
      filter('inspector', person, filters.inspector !== undefined),
      filter('place', place, filters.place !== undefined),
      days('dates', filters.from, filters.to),
      on('withCancelled', filters.cancelled),
      typed('search', filters.search),
    ];
  },
  cells: async (input, ids) => {
    const { db, company, language } = input;
    const { column, label } = exportWords(input);
    const rows = await inOrder(ids, (group) =>
      db
        .select({
          id: inspection.id,
          number: inspection.number,
          projectId: inspection.projectId,
          en: inspectionTemplate.nameEn,
          ar: inspectionTemplate.nameAr,
          subject: inspection.subjectLabel,
          status: inspection.status,
          cancelledAt: inspection.cancelledAt,
          inspectorId: inspection.inspectorId,
          plannedOn: inspection.plannedOn,
          inspectedOn: inspection.inspectedOn,
          submittedAt: inspection.submittedAt,
          score: inspection.scorePercent,
          outcome: inspection.scoreOutcome,
          areaId: inspection.areaId,
          locationId: inspection.locationId,
          workZoneId: inspection.workZoneId,
        })
        .from(inspection)
        .innerJoin(inspectionTemplate, eq(inspectionTemplate.id, inspection.templateId))
        .where(inJson(inspection.id, group))
        .all(),
    );
    const [people, placeOf] = await Promise.all([
      userNames(
        db,
        rows.map(({ inspectorId }) => inspectorId),
      ),
      placeNames(db, company.id, rows),
    ]);
    const code = input.projects[0]?.code ?? '';
    return {
      columns: [
        column('reference', 'reference'),
        column('template'),
        column('subject'),
        column('place'),
        column('inspector'),
        column('status', 'status'),
        column('plannedOn', 'date'),
        column('inspectedOn', 'date'),
        column('submittedAt', 'datetime'),
        column('score', 'percent'),
        column('result', 'status'),
      ],
      rows: rows.map((row) => [
        referenceOf(code, 'INS', row.number),
        localized(row, language),
        row.subject,
        placeOf(row),
        people.get(row.inspectorId) ?? null,
        label('inspectionStatus', row.cancelledAt ? 'cancelled' : row.status),
        row.plannedOn,
        row.inspectedOn,
        row.submittedAt?.getTime() ?? null,
        row.score,
        row.outcome && label('inspectionResult', row.outcome),
      ]),
    };
  },
});
