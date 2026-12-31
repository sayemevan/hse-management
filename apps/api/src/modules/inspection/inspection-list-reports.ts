import {
  allItems,
  FINDING_SEVERITIES,
  localized,
  REPORT_FILTERS,
  type ReportBlock,
  type ReportFilterValues,
} from '@hse/shared';
import { and, asc, eq, inArray, isNotNull, isNull, or, type SQL, sql } from 'drizzle-orm';

import { type Database } from '../../database/client';
import { seenRows } from '../../platform/dashboard';
import { inJson } from '../../platform/search';
import {
  allRows,
  forIds,
  groupBy,
  inPlace,
  isOneOf,
  type ListReport,
  listWords,
  managedProjects,
  mean,
  percent,
  projectsOf,
  referenceOf,
  ReportMonths,
  type ReportInput,
} from '../../platform/reporting';
import { activityEntry } from '../../platform/activity';
import { ActionDirectory } from '../action';
import { companyUserName, PermissionResolver, userNames } from '../identity';
import { placeName, placeNames } from '../project';
import {
  inspection,
  inspectionCategory,
  inspectionFinding,
  inspectionItemResult,
  inspectionTemplate,
  inspectionTemplateVersion,
} from './inspection.schema';
import { inspectionFilter, inspectionVisibility } from './inspection.service';

const VIEW = 'projects.inspections.view';
const MANAGE = 'projects.inspections.manage';
const FAILED_ITEMS = 20;
const CATEGORIES = 10;

type SummaryInput = ReportInput<ReportFilterValues<'inspections.summary'>>;
type FindingsInput = ReportInput<ReportFilterValues<'inspections.findings'>>;
type Shared = Pick<SummaryInput['filters'], 'template' | 'category' | 'inspector' | 'place'>;

/** The rows of the inspection list this person sees, in the chosen projects, with its filters. */
function conditions(input: ReportInput<Shared>): SQL | undefined {
  const { filters, company, viewer } = input;
  const seen = seenRows(projectsOf(input), inspection.projectId, VIEW, (granted) =>
    inspectionVisibility(viewer.userId, granted),
  );
  return and(
    eq(inspection.companyId, company.id),
    seen ?? sql`0`,
    filters.template ? eq(inspection.templateId, filters.template) : undefined,
    filters.category ? eq(inspectionTemplate.categoryId, filters.category) : undefined,
    filters.inspector ? eq(inspection.inspectorId, filters.inspector) : undefined,
    inPlace(inspection, filters.place),
  );
}

async function filterLines(input: ReportInput<Shared>) {
  const { db, company, filters, language } = input;
  const { filter } = listWords(input);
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
  const [template, category, person, place] = await Promise.all([
    named(inspectionTemplate, filters.template),
    named(inspectionCategory, filters.category),
    companyUserName(db, company.id, filters.inspector),
    placeName(db, company.id, input.projects[0]?.id, filters.place),
  ]);
  return [
    filter('template', template, filters.template !== undefined),
    filter('category', category, filters.category !== undefined),
    filter('inspector', person, filters.inspector !== undefined),
    filter('place', place, filters.place !== undefined),
  ];
}

// ---- Inspection summary (US-066) ---------------------------------------------------------------

/**
 * Planned for a day of the period, or without a plan inspected in it. Work without a plan counts
 * once it was submitted: a colleague's own unfinished draft isn't part of a report.
 */
const summaryRows = (input: SummaryInput) =>
  allRows(inspection.id, (after, limit) =>
    input.db
      .select({
        id: inspection.id,
        projectId: inspection.projectId,
        templateId: inspection.templateId,
        inspectorId: inspection.inspectorId,
        status: inspection.status,
        cancelledAt: inspection.cancelledAt,
        plannedOn: inspection.plannedOn,
        inspectedOn: inspection.inspectedOn,
        submitCount: inspection.submitCount,
        score: inspection.scorePercent,
        outcome: inspection.scoreOutcome,
        overdue: sql<number>`coalesce(${inspectionFilter('overdue', input.viewer.today)}, 0)`,
        nameEn: inspectionTemplate.nameEn,
        nameAr: inspectionTemplate.nameAr,
      })
      .from(inspection)
      .innerJoin(inspectionTemplate, eq(inspectionTemplate.id, inspection.templateId))
      .where(
        and(
          conditions(input),
          isOneOf(inspection.status, input.filters.status),
          or(
            sql`${inspection.plannedOn} between ${input.from} and ${input.to}`,
            and(
              isNull(inspection.plannedOn),
              sql`${inspection.submitCount} > 0`,
              sql`${inspection.inspectedOn} between ${input.from} and ${input.to}`,
            ),
          ),
          after,
        ),
      )
      .orderBy(asc(inspection.id))
      .limit(limit)
      .all(),
  );
type Row = Awaited<ReturnType<typeof summaryRows>>[number];

const submitted = (row: Row) => row.submitCount > 0;
const onTime = (row: Row) => (row.inspectedOn ?? '9999') <= (row.plannedOn ?? '');
const done = (row: Row) => row.status === 'approved' || row.status === 'closed';
const scores = (rows: readonly Row[]) =>
  rows.flatMap((row) => (submitted(row) && row.score !== null ? [row.score] : []));

async function buildSummary(input: SummaryInput) {
  const words = listWords(input);
  const { say, column, figure } = words;
  const all = await summaryRows(input);
  const rows = all.filter((row) => row.cancelledAt === null);
  const planned = rows.filter((row) => row.plannedOn !== null);
  const due = planned.filter((row) => (row.plannedOn ?? '') <= input.viewer.today);
  const dueSubmitted = due.filter(submitted);
  const plannedSubmitted = planned.filter(submitted);
  const inTime = plannedSubmitted.filter(onTime);
  const scored = scores(rows);

  const managed = managedProjects(input, MANAGE);
  const managedIds = new Set(managed.map(({ id }) => id));
  const people = groupBy(
    rows.filter((row) => managedIds.has(row.projectId)),
    (row) => row.inspectorId,
  );
  const [findings, returned, names, lines] = await Promise.all([
    findingCounts(input.db, rows.filter(done)),
    sentBack(input.db, input.company.id, rows, managedIds),
    userNames(input.db, [...people.keys()]),
    filterLines(input),
  ]);
  const month = (row: Row) => row.plannedOn ?? row.inspectedOn ?? '';
  const months = new ReportMonths(input);

  const facts = (group: readonly Row[]) => [
    group.length,
    group.filter(submitted).length,
    mean(scores(group)),
    group.filter((row) => submitted(row) && row.outcome === 'pass').length,
    group.filter((row) => submitted(row) && row.outcome === 'fail').length,
    group.reduce((sum, row) => sum + (findings.get(row.id) ?? 0), 0),
  ];
  const factColumns = [
    column('total', 'number'),
    column('submitted', 'number'),
    column('averageScore', 'percent'),
    column('passed', 'number'),
    column('failed', 'number'),
    column('findings', 'number'),
  ];
  const [only] = input.projects;
  const templates = [...groupBy(rows, (row) => row.templateId)]
    .map(([id, group]) => ({
      id,
      group,
      name: localized({ en: group[0]?.nameEn, ar: group[0]?.nameAr }, input.language),
    }))
    .sort((a, b) => words.byName(a.name, b.name));
  const byProject = groupBy(rows, (row) => row.projectId);

  const blocks: ReportBlock[] = [
    words.note('inspectionCoverage'),
    {
      kind: 'figures',
      items: [
        figure('total', rows.length),
        figure('submitted', rows.filter(submitted).length),
        figure('approvedOrClosed', rows.filter(done).length),
        figure('overdue', rows.filter((row) => row.overdue).length),
        figure('cancelledCount', all.length - rows.length),
        figure('completionRate', percent(dueSubmitted.length, due.length), 'percent'),
        figure('onTime', percent(inTime.length, plannedSubmitted.length), 'percent'),
        figure('averageScore', mean(scored), 'percent'),
      ],
    },
    {
      kind: 'text',
      tone: 'note',
      text: [
        words.rate('completionDefinition', dueSubmitted.length, due.length),
        words.rate('inspectionOnTimeDefinition', inTime.length, plannedSubmitted.length),
        say('scoreDefinition', { count: scored.length }),
      ].join('\n'),
    },
    {
      kind: 'chart',
      title: say('inspectionsPerMonth'),
      form: 'columns',
      labels: months.labels,
      series: [
        { name: say('planned'), values: months.count(planned.map(month)) },
        { name: say('submitted'), values: months.count(rows.filter(submitted).map(month)) },
      ],
    },
    {
      kind: 'table',
      title: say('byTemplate'),
      columns: [column('template', 'text', 3), ...factColumns],
      rows: templates.map(({ name, group }) => [name, ...facts(group)]),
      // The list belongs to one project.
      ...(input.projects.length === 1 && only
        ? {
            links: templates.map(
              ({ id }) =>
                `/projects/${only.id}/inspections?template=${id}&from=${input.from}&to=${input.to}`,
            ),
          }
        : {}),
      empty: say('noRecords'),
    },
  ];
  if (input.projects.length > 1)
    blocks.push({
      kind: 'table',
      title: say('byProject'),
      columns: [column('project', 'reference', 2), ...factColumns],
      rows: input.projects.map(({ id, code }) => [code, ...facts(byProject.get(id) ?? [])]),
      empty: say('noRecords'),
    });
  if (managed.length > 0)
    blocks.push(
      {
        kind: 'table',
        title: say('byInspector'),
        columns: [
          column('inspector', 'text', 3),
          column('assigned', 'number'),
          column('submitted', 'number'),
          column('onTime', 'percent'),
          column('sentBack', 'number'),
        ],
        rows: [...people]
          .map(([id, group]) => ({ name: names.get(id) ?? '', group }))
          .sort((a, b) => words.byName(a.name, b.name))
          .map(({ name, group }) => {
            const theirs = group.filter((row) => row.plannedOn !== null && submitted(row));
            return [
              name,
              group.length,
              group.filter(submitted).length,
              percent(theirs.filter(onTime).length, theirs.length),
              group.filter((row) => returned.has(row.id)).length,
            ];
          }),
        empty: say('noRecords'),
      },
      ...words.peopleNote(managed),
    );
  return words.document(
    'inspectionSummary',
    [...lines, words.filterOf('status', 'inspectionStatus', input.filters.status)],
    blocks,
  );
}

async function findingCounts(db: Database, rows: readonly Row[]): Promise<Map<string, number>> {
  const counts = await forIds(
    rows.map(({ id }) => id),
    (ids) =>
      db
        .select({ id: inspectionFinding.inspectionId, n: sql<number>`count(*)` })
        .from(inspectionFinding)
        .where(inJson(inspectionFinding.inspectionId, ids))
        .groupBy(inspectionFinding.inspectionId)
        .all(),
  );
  return new Map(counts.map(({ id, n }) => [id, n]));
}

/** Inspections an approver sent back at least once; a withdrawal by the inspector isn't one. */
async function sentBack(
  db: Database,
  companyId: string,
  rows: readonly Row[],
  projects: ReadonlySet<string>,
): Promise<Set<string>> {
  const found = await forIds(
    rows.flatMap((row) => (submitted(row) && projects.has(row.projectId) ? [row.id] : [])),
    (ids) =>
      db
        .selectDistinct({ id: activityEntry.entityId })
        .from(activityEntry)
        .where(
          and(
            eq(activityEntry.companyId, companyId),
            eq(activityEntry.entityType, 'inspection'),
            eq(activityEntry.action, 'inspection.returned'),
            inJson(activityEntry.entityId, ids),
          ),
        )
        .all(),
  );
  return new Set(found.map(({ id }) => id));
}

export const inspectionSummaryReport: ListReport<SummaryInput['filters']> = {
  key: 'inspections.summary',
  scope: 'projects',
  permission: VIEW,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['inspections.summary'],
  build: buildSummary,
};

// ---- Findings (US-066) -------------------------------------------------------------------------

/** Approved and closed inspections whose inspection day is in the period. */
const inspected = (input: FindingsInput) =>
  and(
    conditions(input),
    inArray(inspection.status, ['approved', 'closed']),
    isNull(inspection.cancelledAt),
    sql`${inspection.inspectedOn} between ${input.from} and ${input.to}`,
  );
const findingConditions = (input: FindingsInput) =>
  and(
    inspected(input),
    isOneOf(inspectionFinding.severity, input.filters.severity),
    isOneOf(inspectionFinding.status, input.filters.status),
  );

/** The 20 items that failed most often, each with its name from the newest version used here. */
async function failedItems(input: FindingsInput) {
  const failed = sql<number>`sum(${inspectionItemResult.result} = 'fail')`;
  const rows = await input.db
    .select({
      templateId: inspection.templateId,
      nameEn: inspectionTemplate.nameEn,
      nameAr: inspectionTemplate.nameAr,
      itemKey: inspectionItemResult.itemKey,
      versionId: inspection.templateVersionId,
      // With max(), SQLite takes the other columns from that row.
      versionNo: sql<number>`max(${inspectionTemplateVersion.versionNo})`,
      checked: sql<number>`sum(${inspectionItemResult.result} in ('pass', 'fail', 'observation'))`,
      failed,
    })
    .from(inspectionItemResult)
    .innerJoin(inspection, eq(inspection.id, inspectionItemResult.inspectionId))
    .innerJoin(inspectionTemplate, eq(inspectionTemplate.id, inspection.templateId))
    .innerJoin(
      inspectionTemplateVersion,
      eq(inspectionTemplateVersion.id, inspection.templateVersionId),
    )
    .where(and(inspected(input), isNotNull(inspectionItemResult.result)))
    .groupBy(inspection.templateId, inspectionItemResult.itemKey)
    .having(sql`${failed} > 0`)
    .orderBy(sql`${failed} desc`, asc(inspection.templateId), asc(inspectionItemResult.itemKey))
    .limit(FAILED_ITEMS)
    .all();
  const versions = await forIds(
    rows.map(({ versionId }) => versionId),
    (ids) =>
      input.db
        .select({ id: inspectionTemplateVersion.id, content: inspectionTemplateVersion.content })
        .from(inspectionTemplateVersion)
        .where(inJson(inspectionTemplateVersion.id, ids))
        .all(),
  );
  const contents = new Map(versions.map(({ id, content }) => [id, content]));
  return rows.map((row) => {
    const content = contents.get(row.versionId);
    const item = content && allItems(content).find(({ key }) => key === row.itemKey);
    return [
      localized({ en: row.nameEn, ar: row.nameAr }, input.language),
      localized(item?.question, input.language) || row.itemKey,
      Number(row.checked),
      Number(row.failed),
    ];
  });
}

async function buildFindings(input: FindingsInput) {
  const words = listWords(input);
  const { say, column, figure, label } = words;
  const { db, company, viewer, clock, language } = input;
  const rows = await allRows(inspectionFinding.id, (after, limit) =>
    db
      .select({
        id: inspectionFinding.id,
        seq: inspectionFinding.seq,
        description: inspectionFinding.description,
        severity: inspectionFinding.severity,
        categoryEn: inspectionFinding.categoryEn,
        categoryAr: inspectionFinding.categoryAr,
        responsibleId: inspectionFinding.responsibleId,
        dueOn: inspectionFinding.dueOn,
        status: inspectionFinding.status,
        inspectionId: inspection.id,
        number: inspection.number,
        projectId: inspection.projectId,
        areaId: inspection.areaId,
        locationId: inspection.locationId,
        workZoneId: inspection.workZoneId,
      })
      .from(inspectionFinding)
      .innerJoin(inspection, eq(inspection.id, inspectionFinding.inspectionId))
      .innerJoin(inspectionTemplate, eq(inspectionTemplate.id, inspection.templateId))
      .where(and(findingConditions(input), after))
      .orderBy(asc(inspectionFinding.id))
      .limit(limit)
      .all(),
  );
  const isOpen = (row: (typeof rows)[number]) =>
    row.status === 'open' || row.status === 'action_raised';
  const isLate = (row: (typeof rows)[number]) => isOpen(row) && row.dueOn < viewer.today;
  const [names, placeOf, actions, items, lines] = await Promise.all([
    userNames(db, rows.flatMap((row) => row.responsibleId ?? [])),
    placeNames(db, company.id, rows),
    new ActionDirectory(db, new PermissionResolver(db, clock)).actionsForSource(
      company.id,
      'inspection',
      rows.map(({ id }) => id),
    ),
    failedItems(input),
    filterLines(input),
  ]);
  const codes = new Map(input.projects.map(({ id, code }) => [id, code]));
  const actionsOf = groupBy(
    actions.filter((action) => !action.voided),
    (action) => action.recordId,
  );
  const categoryOf = (row: (typeof rows)[number]) =>
    localized({ en: row.categoryEn, ar: row.categoryAr }, language);
  const categories = [...groupBy(rows, (row) => categoryOf(row) || say('noCategory'))]
    .map(([name, group]) => ({ name, n: group.length }))
    .sort((a, b) => b.n - a.n || words.byName(a.name, b.name))
    .slice(0, CATEGORIES);
  const severities = [...FINDING_SEVERITIES].reverse();
  const byProject = groupBy(rows, (row) => row.projectId);
  const register = [...rows].sort(
    (a, b) =>
      severities.indexOf(a.severity) - severities.indexOf(b.severity) ||
      a.dueOn.localeCompare(b.dueOn) ||
      a.number - b.number ||
      a.seq - b.seq,
  );
  const code = (projectId: string) => codes.get(projectId) ?? '';

  const blocks: ReportBlock[] = [
    words.note('findingsCoverage'),
    {
      kind: 'figures',
      items: [
        figure('total', rows.length),
        figure('open', rows.filter(isOpen).length),
        figure('resolved', rows.filter((row) => row.status === 'resolved').length),
        figure('noActionNeeded', rows.filter((row) => row.status === 'no_action').length),
        figure('overdue', rows.filter(isLate).length),
      ],
    },
    {
      kind: 'chart',
      title: say('bySeverity'),
      form: 'bars',
      labels: severities.map((severity) => label('severity', severity)),
      series: [
        {
          name: say('findings'),
          values: severities.map(
            (severity) => rows.filter((row) => row.severity === severity).length,
          ),
        },
      ],
    },
    {
      kind: 'chart',
      title: say('topCategories'),
      form: 'bars',
      labels: categories.map(({ name }) => name),
      series: [{ name: say('findings'), values: categories.map(({ n }) => n) }],
    },
  ];
  if (input.projects.length > 1)
    blocks.push({
      kind: 'table',
      title: say('byProject'),
      columns: [
        column('project', 'reference', 2),
        column('total', 'number'),
        column('open', 'number'),
        column('overdue', 'number'),
      ],
      rows: input.projects.map((item) => {
        const group = byProject.get(item.id) ?? [];
        return [
          item.code,
          group.length,
          group.filter(isOpen).length,
          group.filter(isLate).length,
        ];
      }),
      empty: say('noRecords'),
    });
  blocks.push(
    {
      kind: 'table',
      title: say('failedMost'),
      columns: [
        column('template', 'text', 2),
        column('item', 'text', 4),
        column('timesChecked', 'number'),
        column('timesFailed', 'number'),
      ],
      rows: items,
      empty: say('noneFailed'),
    },
    {
      kind: 'table',
      title: say('register'),
      columns: [
        column('reference', 'reference', 2),
        column('description', 'text', 4),
        column('severity', 'status'),
        column('category', 'text', 1.5),
        column('place', 'text', 2),
        column('responsible', 'text', 1.5),
        column('due', 'date', 1.3),
        column('status', 'status', 1.3),
        column('action', 'reference', 2),
      ],
      rows: register.map((row) => [
        `${referenceOf(code(row.projectId), 'INS', row.number)} / ${String(row.seq)}`,
        row.description,
        label('severity', row.severity),
        categoryOf(row) || null,
        placeOf(row),
        names.get(row.responsibleId ?? '') ?? null,
        row.dueOn,
        label('findingStatus', row.status),
        (actionsOf.get(row.id) ?? [])
          .map((action) => referenceOf(code(action.projectId), 'ACT', action.number))
          .join('\n') || null,
      ]),
      links: register.map(
        (row) => `/projects/${row.projectId}/inspections/${row.inspectionId}#finding-${row.id}`,
      ),
      empty: say('noRecords'),
    },
  );
  return words.document(
    'inspectionFindings',
    [
      ...lines,
      words.filterOf('severity', 'severity', input.filters.severity),
      words.filterOf('status', 'findingStatus', input.filters.status),
    ],
    blocks,
  );
}

export const inspectionFindingsReport: ListReport<FindingsInput['filters']> = {
  key: 'inspections.findings',
  scope: 'projects',
  permission: VIEW,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['inspections.findings'],
  count: async (input) => {
    const row = await input.db
      .select({ n: sql<number>`count(*)` })
      .from(inspectionFinding)
      .innerJoin(inspection, eq(inspection.id, inspectionFinding.inspectionId))
      .innerJoin(inspectionTemplate, eq(inspectionTemplate.id, inspection.templateId))
      .where(findingConditions(input))
      .get();
    return row?.n ?? 0;
  },
  build: buildFindings,
};
