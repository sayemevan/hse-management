import {
  localized,
  reportLabel,
  REPORT_FILTERS,
  type ReportBlock,
  type ReportFilterValues,
  SAFETY_EVENT_FAMILIES,
  SAFETY_SEVERITIES,
} from '@hse/shared';
import { and, asc, eq, isNotNull, isNull, type SQL, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import { seenRows } from '../../platform/dashboard';
import {
  allRows,
  daysFrom,
  duringPeriod,
  type ExportTable,
  forIds,
  groupBy,
  inPlace,
  isOneOf,
  type ListReport,
  listWords,
  mean,
  projectsOf,
  referenceOf,
  ReportMonths,
  type ReportInput,
  round,
} from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { ActionDirectory } from '../action';
import { PermissionResolver } from '../identity';
import { placeName, placeNames } from '../project';
import {
  safetyEvent,
  safetyEventCategoryLink,
  safetyEventCause,
  safetyEventInvestigation,
  safetyEventRecommendation,
  safetyEventType,
  safetyListItem,
} from './safety-event.schema';
import {
  environmentCondition,
  safetyEventFilter,
  safetyEventVisibility,
} from './safety-event.service';

// O-339: these reports read no table with people, injuries, witnesses or files.

const VIEW = 'projects.safety_events.view';
const GROUPS = 10;

type Filters = ReportFilterValues<'safety_events.summary'>;
type Input = ReportInput<Filters>;

const severity = sql<
  (typeof SAFETY_SEVERITIES)[number]
>`coalesce(${safetyEvent.severity}, ${safetyEvent.reportedSeverity})`;

/** The events of the list this person sees that occurred in the period. Voided ones never. */
function conditions(input: Input): SQL | undefined {
  const { filters, company, viewer } = input;
  const seen = seenRows(projectsOf(input), safetyEvent.projectId, VIEW, (granted) =>
    safetyEventVisibility(viewer.userId, granted),
  );
  return and(
    eq(safetyEvent.companyId, company.id),
    isNull(safetyEvent.voidedAt),
    seen ?? sql`0`,
    duringPeriod(safetyEvent.occurredAt, input),
    filters.family ? eq(safetyEvent.family, filters.family) : undefined,
    filters.type ? eq(safetyEvent.typeId, filters.type) : undefined,
    isOneOf(severity, filters.severity),
    isOneOf(safetyEvent.status, filters.status),
    environmentCondition(filters.environment),
    inPlace(safetyEvent, filters.place),
  );
}

async function filterLines(input: Input) {
  const { db, company, filters, language } = input;
  const { filter, filterOf } = listWords(input);
  const [type, place] = await Promise.all([
    filters.type
      ? db
          .select({ en: safetyEventType.nameEn, ar: safetyEventType.nameAr })
          .from(safetyEventType)
          .where(and(eq(safetyEventType.id, filters.type), eq(safetyEventType.companyId, company.id)))
          .get()
      : undefined,
    placeName(db, company.id, input.projects[0]?.id, filters.place),
  ]);
  return [
    filterOf('family', 'eventFamily', filters.family),
    filter('eventType', type && localized(type, language), filters.type !== undefined),
    filterOf('severity', 'severity', filters.severity),
    filterOf('status', 'eventStatus', filters.status),
    filterOf('environmental', 'environment', filters.environment),
    filter('place', place, filters.place !== undefined),
  ];
}

export const registerRows = (db: Database, today: string) =>
  db
    .select({
      id: safetyEvent.id,
      number: safetyEvent.number,
      projectId: safetyEvent.projectId,
      typeId: safetyEvent.typeId,
      typeEn: safetyEventType.nameEn,
      typeAr: safetyEventType.nameAr,
      family: safetyEvent.family,
      title: safetyEvent.title,
      occurredAt: safetyEvent.occurredAt,
      late: safetyEvent.reportedLate,
      severity,
      reviewed: isNotNull(safetyEvent.severity).mapWith(Boolean),
      riskBand: safetyEvent.riskBand,
      riskBandLabel: safetyEvent.riskBandLabel,
      status: safetyEvent.status,
      closedAt: safetyEvent.closedAt,
      voidedAt: safetyEvent.voidedAt,
      overdue: safetyEventFilter('overdue', today).mapWith(Boolean),
      investigationDue: safetyEventInvestigation.dueOn,
      areaId: safetyEvent.areaId,
      locationId: safetyEvent.locationId,
      workZoneId: safetyEvent.workZoneId,
    })
    .from(safetyEvent)
    .innerJoin(safetyEventType, eq(safetyEventType.id, safetyEvent.typeId))
    .leftJoin(safetyEventInvestigation, eq(safetyEventInvestigation.eventId, safetyEvent.id));
type RegisterRow = Awaited<ReturnType<typeof registerRows>>[number];

const eventRows = (input: Input) =>
  allRows(safetyEvent.id, (after, limit) =>
    registerRows(input.db, input.viewer.today)
      .where(and(conditions(input), after))
      .orderBy(asc(safetyEvent.id))
      .limit(limit)
      .all(),
  );
type Row = Awaited<ReturnType<typeof eventRows>>[number];

// ---- Safety event summary (US-068) -------------------------------------------------------------

async function buildSummary(input: Input) {
  const words = listWords(input);
  const { say, column, figure, label } = words;
  const { db, language } = input;
  const rows = await eventRows(input);
  const ids = rows.map(({ id }) => id);
  const nameOf = (row: { en: string | null; ar: string | null }) => localized(row, language);
  const [categories, causes, lines] = await Promise.all([
    forIds(ids, (group) =>
      db
        .select({ en: safetyListItem.nameEn, ar: safetyListItem.nameAr, id: safetyListItem.id })
        .from(safetyEventCategoryLink)
        .innerJoin(safetyListItem, eq(safetyListItem.id, safetyEventCategoryLink.categoryId))
        .where(inJson(safetyEventCategoryLink.eventId, group))
        .all(),
    ),
    forIds(ids, (group) =>
      db
        .select({
          kind: safetyEventCause.kind,
          id: safetyListItem.id,
          en: safetyListItem.nameEn,
          ar: safetyListItem.nameAr,
        })
        .from(safetyEventCause)
        .innerJoin(safetyListItem, eq(safetyListItem.id, safetyEventCause.categoryId))
        .innerJoin(
          safetyEventInvestigation,
          eq(safetyEventInvestigation.eventId, safetyEventCause.eventId),
        )
        .where(
          and(
            inJson(safetyEventCause.eventId, group),
            isNull(safetyEventCause.removedAt),
            isNotNull(safetyEventInvestigation.completedAt),
          ),
        )
        .all(),
    ),
    filterLines(input),
  ]);

  const count = (group: readonly Row[], is: (row: Row) => boolean) => group.filter(is).length;
  const isOpen = (row: Row) => row.status !== 'closed';
  const isSevere = (row: Row) => row.severity === 'critical' || row.severity === 'high';
  const ofFamily = (family: Row['family']) => (row: Row) => row.family === family;
  const ranked = <T extends { id: string; en: string | null; ar: string | null }>(
    items: readonly T[],
  ) =>
    [...groupBy(items, ({ id }) => id).values()]
      .map((group) => ({ name: group[0] ? nameOf(group[0]) : '', n: group.length }))
      .sort((a, b) => b.n - a.n || words.byName(a.name, b.name));
  const rootCauses = ranked(causes.filter(({ kind }) => kind === 'root'));
  const severities = [...SAFETY_SEVERITIES].reverse();
  const months = new ReportMonths(input);
  const types = [...groupBy(rows, ({ typeId }) => typeId).values()]
    .map((group) => ({
      group,
      name: nameOf({ en: group[0]?.typeEn ?? null, ar: group[0]?.typeAr ?? null }),
    }))
    .sort((a, b) => b.group.length - a.group.length || words.byName(a.name, b.name));
  const byProject = groupBy(rows, ({ projectId }) => projectId);

  const blocks: ReportBlock[] = [
    {
      kind: 'figures',
      items: [
        figure('total', rows.length),
        figure('hazards', count(rows, ofFamily('hazard'))),
        figure('nearMisses', count(rows, ofFamily('near_miss'))),
        figure('incidents', count(rows, ofFamily('incident'))),
        figure('open', count(rows, isOpen)),
        figure('closed', count(rows, (row) => !isOpen(row))),
        figure('criticalHigh', count(rows, isSevere)),
        figure('reportedLate', count(rows, (row) => row.late)),
        figure('overdueInvestigations', count(rows, (row) => row.overdue)),
      ],
    },
    {
      kind: 'text',
      tone: 'note',
      text: [
        say('readingNumbers'),
        say('notReviewed', { count: count(rows, (row) => !row.reviewed) }),
      ].join('\n'),
    },
    {
      kind: 'chart',
      title: say('eventsPerMonth'),
      form: 'columns',
      stacked: true,
      labels: months.labels,
      series: SAFETY_EVENT_FAMILIES.map((family) => ({
        name: label('eventFamily', family),
        values: months.count(rows.filter(ofFamily(family)).map((row) => row.occurredAt.getTime())),
      })),
    },
    {
      kind: 'chart',
      title: say('bySeverity'),
      form: 'bars',
      labels: severities.map((value) => label('severity', value)),
      series: [
        {
          name: say('total'),
          values: severities.map((value) => count(rows, (row) => row.severity === value)),
        },
      ],
    },
    {
      kind: 'chart',
      title: say('rootCauses'),
      form: 'bars',
      labels: rootCauses.slice(0, GROUPS).map(({ name }) => name),
      series: [{ name: say('count'), values: rootCauses.slice(0, GROUPS).map(({ n }) => n) }],
    },
    {
      kind: 'table',
      title: say('byType'),
      columns: [
        column('eventType', 'text', 3),
        column('total', 'number'),
        ...severities.map((value) => ({
          key: value,
          label: label('severity', value),
          type: 'number' as const,
        })),
        column('open', 'number'),
      ],
      rows: types.map(({ name, group }) => [
        name,
        group.length,
        ...severities.map((value) => count(group, (row) => row.severity === value)),
        count(group, isOpen),
      ]),
      empty: say('noRecords'),
    },
    {
      kind: 'table',
      title: say('byCategory'),
      columns: [column('category', 'text', 4), column('total', 'number')],
      rows: ranked(categories).map(({ name, n }) => [name, n]),
      empty: say('noRecords'),
    },
    words.note('twoCategories'),
  ];
  if (input.projects.length > 1)
    blocks.push({
      kind: 'table',
      title: say('byProject'),
      columns: [
        column('project', 'reference', 1.5),
        column('hazards', 'number'),
        column('nearMisses', 'number'),
        column('incidents', 'number'),
        column('criticalHigh', 'number'),
        column('open', 'number'),
        column('overdueInvestigations', 'number', 1.3),
        column('daysToClose', 'number', 1.3),
      ],
      rows: input.projects.map(({ id, code }) => {
        const group = byProject.get(id) ?? [];
        return [
          code,
          ...SAFETY_EVENT_FAMILIES.map((family) => count(group, ofFamily(family))),
          count(group, isSevere),
          count(group, isOpen),
          count(group, (row) => row.overdue),
          round(
            mean(
              group.flatMap((row) =>
                row.closedAt === null ? [] : [daysFrom(row.occurredAt, row.closedAt)],
              ),
            ),
          ),
        ];
      }),
      empty: say('noRecords'),
    });
  blocks.push({
    kind: 'table',
    title: say('causesOfCompleted'),
    columns: [column('kind', 'text', 2), column('causeGroup', 'text', 4), column('count', 'number')],
    rows: (['immediate', 'root'] as const).flatMap((kind) =>
      ranked(causes.filter((cause) => cause.kind === kind)).map(({ name, n }) => [
        reportLabel('causeKind', kind, language),
        name,
        n,
      ]),
    ),
    empty: say('noCauses'),
  });
  return words.document('eventSummary', lines, blocks);
}

export const safetyEventSummaryReport: ListReport<Filters> = {
  key: 'safety_events.summary',
  scope: 'projects',
  permission: VIEW,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['safety_events.summary'],
  build: buildSummary,
};

// ---- Safety event register (US-068) ------------------------------------------------------------

/** Open actions of each event: they belong to its recommendations (T-89). */
async function openActions(input: ReportInput<unknown>, ids: readonly string[]): Promise<Map<string, number>> {
  const recommendations = await forIds(ids, (group) =>
    input.db
      .select({ id: safetyEventRecommendation.id, eventId: safetyEventRecommendation.eventId })
      .from(safetyEventRecommendation)
      .where(inJson(safetyEventRecommendation.eventId, group))
      .all(),
  );
  const actions = await new ActionDirectory(
    input.db,
    new PermissionResolver(input.db, input.clock),
  ).summaryForSource(
    input.company.id,
    'safety_event',
    recommendations.map(({ id }) => id),
  );
  const result = new Map<string, number>();
  for (const { id, eventId } of recommendations) {
    const counts = actions.get(id) ?? {};
    const open = Object.entries(counts).reduce(
      (sum, [status, n]) => (status === 'closed' ? sum : sum + n),
      0,
    );
    result.set(eventId, (result.get(eventId) ?? 0) + open);
  }
  return result;
}

/** The columns of the register, also for the exported list (US-070). */
export async function eventCells(
  input: ReportInput<unknown>,
  rows: readonly RegisterRow[],
): Promise<ExportTable> {
  const { column, label } = listWords(input);
  const { db, company, language } = input;
  const [placeOf, actions] = await Promise.all([
    placeNames(db, company.id, rows),
    openActions(
      input,
      rows.map(({ id }) => id),
    ),
  ]);
  const codes = new Map(input.projects.map(({ id, code }) => [id, code]));
  return {
    columns: [
      column('reference', 'reference', 1.7),
      column('occurred', 'datetime', 1.3),
      column('eventType', 'text', 1.5),
      column('title', 'text', 3),
      column('place', 'text', 1.7),
      column('severity', 'status'),
      column('riskBand', 'status'),
      column('status', 'status', 1.3),
      column('investigationDue', 'date', 1.2),
      column('closedOn', 'datetime', 1.3),
      column('openActions', 'number'),
    ],
    rows: rows.map((row) => [
      referenceOf(codes.get(row.projectId) ?? '', 'EVT', row.number),
      row.occurredAt.getTime(),
      localized({ en: row.typeEn, ar: row.typeAr }, language),
      row.title,
      placeOf(row),
      label('severity', row.severity),
      row.riskBand && (localized(row.riskBandLabel, language) || label('riskBand', row.riskBand)),
      label('eventStatus', row.status),
      row.investigationDue,
      row.closedAt?.getTime() ?? null,
      actions.get(row.id) ?? 0,
    ]),
  };
}

async function buildRegister(input: Input) {
  const words = listWords(input);
  const { say } = words;
  const rows = await eventRows(input);
  rows.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || b.number - a.number);
  const [cells, lines] = await Promise.all([eventCells(input, rows), filterLines(input)]);
  return words.document('eventRegister', lines, [
    { kind: 'figures', items: [words.figure('total', rows.length)] },
    {
      kind: 'table',
      title: say('register'),
      ...cells,
      links: rows.map((row) => `/projects/${row.projectId}/safety-events/${row.id}`),
      empty: say('noRecords'),
    },
  ]);
}

export const safetyEventRegisterReport: ListReport<Filters> = {
  key: 'safety_events.register',
  scope: 'projects',
  permission: VIEW,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['safety_events.register'],
  count: async (input) => {
    const row = await input.db
      .select({ n: sql<number>`count(*)` })
      .from(safetyEvent)
      .where(conditions(input))
      .get();
    return row?.n ?? 0;
  },
  build: buildRegister,
};
