import {
  equipmentAvailability,
  equipmentWarnings,
  localized,
  type ListExportFilters,
} from '@hse/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';

import {
  exportWords,
  type ExportTable,
  forIds,
  groupBy,
  inOrder,
  listExport,
  listReader,
  type ReportInput,
} from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { placeNames, ProjectDirectory } from '../project';
import {
  equipment,
  equipmentAssignment,
  equipmentCategory,
  equipmentCertificate,
  equipmentHold,
  equipmentSchedule,
} from './equipment.schema';
import { companyEquipment, equipmentRows, projectEquipment } from './equipment.service';

type Input = ReportInput<ListExportFilters<'equipment.list'>>;

async function filterLines(input: Input) {
  const { filters, db, company, language } = input;
  const { filterOf, filter, typed } = exportWords(input);
  const category = filters.category
    ? await db
        .select({ en: equipmentCategory.nameEn, ar: equipmentCategory.nameAr })
        .from(equipmentCategory)
        .where(
          and(eq(equipmentCategory.id, filters.category), eq(equipmentCategory.companyId, company.id)),
        )
        .get()
    : undefined;
  return [
    filterOf('view', 'equipmentFilter', filters.filter),
    filter('category', category && localized(category, language), filters.category !== undefined),
    typed('search', filters.search),
  ];
}

/** `projectId`: the list of one project, with the place there. */
async function cells(
  input: ReportInput<unknown>,
  ids: readonly string[],
  projectId: string | null,
): Promise<ExportTable> {
  const { db, company, language, viewer } = input;
  const { column, label, list } = exportWords(input);
  const { today } = viewer;
  const [rows, holds, schedules, certificates, assignments] = await Promise.all([
    inOrder(ids, (group) =>
      db
        .select({
          id: equipment.id,
          code: equipment.code,
          name: equipment.name,
          serial: equipment.serial,
          retiredAt: equipment.retiredAt,
          en: equipmentCategory.nameEn,
          ar: equipmentCategory.nameAr,
          required: equipmentCategory.requiredCertificates,
        })
        .from(equipment)
        .innerJoin(equipmentCategory, eq(equipmentCategory.id, equipment.categoryId))
        .where(inJson(equipment.id, group))
        .all(),
    ),
    forIds(ids, (group) =>
      db
        .select({ equipmentId: equipmentHold.equipmentId })
        .from(equipmentHold)
        .where(and(inJson(equipmentHold.equipmentId, group), isNull(equipmentHold.closedAt)))
        .all(),
    ),
    forIds(ids, (group) =>
      db
        .select({
          equipmentId: equipmentSchedule.equipmentId,
          nextDueOn: equipmentSchedule.nextDueOn,
          noticeDays: equipmentSchedule.noticeDays,
          lastDoneOn: equipmentSchedule.lastDoneOn,
        })
        .from(equipmentSchedule)
        .where(
          and(inJson(equipmentSchedule.equipmentId, group), eq(equipmentSchedule.active, true)),
        )
        .all(),
    ),
    forIds(ids, (group) =>
      db
        .select({
          equipmentId: equipmentCertificate.equipmentId,
          type: equipmentCertificate.type,
          expiresOn: equipmentCertificate.expiresOn,
        })
        .from(equipmentCertificate)
        .where(
          and(
            inJson(equipmentCertificate.equipmentId, group),
            isNull(equipmentCertificate.voidedAt),
            isNull(equipmentCertificate.replacedAt),
          ),
        )
        .all(),
    ),
    forIds(ids, (group) =>
      db
        .select({
          equipmentId: equipmentAssignment.equipmentId,
          projectId: equipmentAssignment.projectId,
          areaId: equipmentAssignment.areaId,
          locationId: equipmentAssignment.locationId,
          workZoneId: equipmentAssignment.workZoneId,
        })
        .from(equipmentAssignment)
        .where(
          and(
            inJson(equipmentAssignment.equipmentId, group),
            sql`${equipmentAssignment.fromOn} <= ${today} and (${equipmentAssignment.toOn} is null or ${equipmentAssignment.toOn} >= ${today})`,
          ),
        )
        .all(),
    ),
  ]);
  const here = assignments.filter((row) => row.projectId === projectId);
  const [projects, placeOf] = await Promise.all([
    new ProjectDirectory(db).getMany(company.id, [
      ...new Set(assignments.map((row) => row.projectId)),
    ]),
    placeNames(db, company.id, here),
  ]);
  const held = new Set(holds.map(({ equipmentId }) => equipmentId));
  const byItem = <T extends { equipmentId: string }>(found: readonly T[]) =>
    groupBy(found, ({ equipmentId }) => equipmentId);
  const [schedulesOf, certificatesOf, assignmentsOf, hereOf] = [
    byItem(schedules),
    byItem(certificates),
    byItem(assignments),
    byItem(here),
  ];
  return {
    columns: [
      column('assetCode', 'reference'),
      column('name'),
      column('category'),
      column('serial', 'reference'),
      column('availability', 'status'),
      column('attention', 'status'),
      column('nextInspection', 'date'),
      projectId ? column('place') : column('projects', 'reference'),
    ],
    rows: rows.map((row) => {
      const mine = schedulesOf.get(row.id) ?? [];
      const retired = row.retiredAt !== null;
      const warnings = retired
        ? []
        : equipmentWarnings(
            {
              schedules: mine,
              certificates: certificatesOf.get(row.id) ?? [],
              requiredCertificates: row.required,
            },
            today,
          );
      const at = hereOf.get(row.id)?.[0];
      const codes = retired
        ? []
        : (assignmentsOf.get(row.id) ?? [])
            .flatMap((item) => projects.get(item.projectId)?.code ?? [])
            .sort((a, b) => a.localeCompare(b));
      return [
        row.code,
        row.name,
        localized(row, language),
        row.serial,
        label('equipmentAvailability', equipmentAvailability(retired, held.has(row.id) ? 1 : 0)),
        list(warnings.map((warning) => label('equipmentWarning', warning))),
        retired ? null : (mine.map(({ nextDueOn }) => nextDueOn).sort()[0] ?? null),
        projectId ? (at ? placeOf(at) : null) : codes.join(', '),
      ];
    }),
  };
}

/** US-070: the equipment on a project today. */
export const equipmentListExport = listExport('equipment.list', {
  title: 'equipmentList',
  table: equipment,
  id: equipment.id,
  rows: (input) => {
    const { company, projectId, today } = listReader(input);
    return equipmentRows(projectEquipment(company.id, projectId, today), input.filters, today);
  },
  filters: filterLines,
  cells: (input, ids) => cells(input, ids, input.projects[0]?.id ?? null),
});

/** US-070, O-283: every item of the company. */
export const equipmentRegisterExport = listExport('equipment.register', {
  title: 'equipmentRegister',
  table: equipment,
  id: equipment.id,
  rows: ({ company, filters, viewer }) =>
    equipmentRows(companyEquipment(company.id, filters, viewer.today), filters, viewer.today),
  filters: async (input) => {
    const { filters, db, company } = input;
    const { filter, on } = exportWords(input);
    const [lines, project] = await Promise.all([
      filterLines(input),
      filters.project ? new ProjectDirectory(db).get(company.id, filters.project) : null,
    ]);
    return [
      filter('project', project && `${project.code} · ${project.name}`, filters.project !== undefined),
      on('noProject', filters.unassigned),
      on('retiredItems', filters.retired),
      ...lines,
    ];
  },
  cells: (input, ids) => cells(input, ids, null),
});
