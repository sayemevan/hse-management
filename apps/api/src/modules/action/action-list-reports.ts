import {
  ACTION_PRIORITIES,
  ACTION_SOURCES,
  daysBetween,
  REPORT_FILTERS,
  type ReportBlock,
  type ReportFilterValues,
} from '@hse/shared';
import { and, asc, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import { seenRows } from '../../platform/dashboard';
import {
  allRows,
  daysFrom,
  duringPeriod,
  type ExportTable,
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
  round,
} from '../../platform/reporting';
import { type UserSummary, userSummaries } from '../identity';
import { placeName, placeNames } from '../project';
import { ACTIVE, dueCondition } from './action.repository';
import { action, actionUpdate } from './action.schema';

const VIEW = 'projects.actions.view';
const MANAGE = 'projects.actions.manage';

type SummaryInput = ReportInput<ReportFilterValues<'actions.summary'>>;
type RegisterInput = ReportInput<ReportFilterValues<'actions.register'>>;

/** The actions of the list this person sees, in the chosen projects. Voided ones never. */
function conditions(input: SummaryInput | RegisterInput): SQL | undefined {
  const { filters, company } = input;
  return and(
    eq(action.companyId, company.id),
    isNull(action.voidedAt),
    seenRows(projectsOf(input), action.projectId, VIEW) ?? sql`0`,
    isOneOf(action.priority, filters.priority),
    isOneOf(action.type, filters.type),
    filters.source ? eq(action.sourceModule, filters.source) : undefined,
    filters.owner ? eq(action.ownerId, filters.owner) : undefined,
    inPlace(action, filters.place),
  );
}

async function filterLines(input: SummaryInput | RegisterInput) {
  const { db, company, filters } = input;
  const { filter, filterOf } = listWords(input);
  const [people, place] = await Promise.all([
    userSummaries(db, filters.owner ? [filters.owner] : []),
    placeName(db, company.id, input.projects[0]?.id, filters.place),
  ]);
  const owner = people.get(filters.owner ?? '');
  return [
    filterOf('priority', 'severity', filters.priority),
    filterOf('type', 'actionType', filters.type),
    filterOf('source', 'actionSource', filters.source),
    filter(
      'owner',
      owner?.companyId === company.id ? owner.fullName : null,
      filters.owner !== undefined,
    ),
    filter('place', place, filters.place !== undefined),
  ];
}

/** An owner who left keeps the name they had, marked (US-113 FR-3). */
const ownerName = (input: ReportInput<unknown>, owner: UserSummary | undefined): string | null =>
  owner
    ? owner.former
      ? listWords(input).say('noLongerActive', { name: owner.fullName })
      : owner.fullName
    : null;

// ---- Action performance (US-113) ---------------------------------------------------------------

/** Actions with something to count: raised, completed or closed in the period, or open now. */
const summaryRows = (input: SummaryInput) =>
  allRows(action.id, (after, limit) =>
    input.db
      .select({
        id: action.id,
        projectId: action.projectId,
        source: action.sourceModule,
        priority: action.priority,
        status: action.status,
        ownerId: action.ownerId,
        createdAt: action.createdAt,
        completedAt: action.completedAt,
        onTime: action.completedOnTime,
        closedAt: action.closedAt,
        raised: duringPeriod(action.createdAt, input).mapWith(Boolean),
        completed: sql`coalesce(${duringPeriod(action.completedAt, input)}, 0)`.mapWith(Boolean),
        closed: sql`coalesce(${duringPeriod(action.closedAt, input)}, 0)`.mapWith(Boolean),
        overdue: sql`${dueCondition('overdue', input.viewer.today)}`.mapWith(Boolean),
      })
      .from(action)
      .where(
        and(
          conditions(input),
          or(
            duringPeriod(action.createdAt, input),
            duringPeriod(action.completedAt, input),
            duringPeriod(action.closedAt, input),
            inArray(action.status, [...ACTIVE, 'completed']),
          ),
          after,
        ),
      )
      .orderBy(asc(action.id))
      .limit(limit)
      .all(),
  );
type Row = Awaited<ReturnType<typeof summaryRows>>[number];

async function buildSummary(input: SummaryInput) {
  const words = listWords(input);
  const { say, column, figure, label } = words;
  const rows = await summaryRows(input);
  const managed = managedProjects(input, MANAGE);
  const managedIds = new Set(managed.map(({ id }) => id));
  const byOwner = groupBy(
    rows.filter((row) => managedIds.has(row.projectId)),
    (row) => row.ownerId,
  );
  const [sentBack, owners, lines] = await Promise.all([
    input.db
      .select({ n: sql<number>`count(distinct ${actionUpdate.actionId})` })
      .from(actionUpdate)
      .innerJoin(action, eq(action.id, actionUpdate.actionId))
      .where(
        and(
          conditions(input),
          eq(actionUpdate.kind, 'send_back'),
          duringPeriod(actionUpdate.createdAt, input),
        ),
      )
      .get(),
    userSummaries(input.db, [...byOwner.keys()]),
    filterLines(input),
  ]);

  const count = (group: readonly Row[], is: (row: Row) => boolean) => group.filter(is).length;
  const isOpen = (row: Row) => ACTIVE.includes(row.status);
  const onTime = (group: readonly Row[]): [number, number] => {
    const completed = group.filter((row) => row.completed);
    return [count(completed, (row) => row.onTime === true), completed.length];
  };
  const closure = (group: readonly Row[]) =>
    round(
      mean(
        group.flatMap((row) =>
          row.closed && row.closedAt ? [daysFrom(row.createdAt, row.closedAt)] : [],
        ),
      ),
    );
  const raised = rows.filter((row) => row.raised);
  const closed = rows.filter((row) => row.closed);
  const overdue = rows.filter((row) => row.overdue);
  const [inTime, completed] = onTime(rows);
  const months = new ReportMonths(input);
  const priorities = [...ACTION_PRIORITIES].reverse();
  const bySource = groupBy(rows, (row) => row.source);
  // A module that this list doesn't know yet still has its line.
  const sources = [
    ...ACTION_SOURCES.filter((source) => bySource.has(source)),
    ...[...bySource.keys()].filter((key) => !(ACTION_SOURCES as readonly string[]).includes(key)),
  ];
  const byProject = groupBy(rows, (row) => row.projectId);
  const basics = (group: readonly Row[]) => [
    count(group, (row) => row.raised),
    count(group, (row) => row.closed),
    count(group, (row) => row.overdue),
  ];
  const basicColumns = [
    column('raised', 'number'),
    column('closed', 'number'),
    column('overdueNow', 'number'),
  ];

  const blocks: ReportBlock[] = [
    { kind: 'heading', text: say('periodFigures') },
    {
      kind: 'figures',
      items: [
        figure('raised', raised.length),
        figure('completed', completed),
        figure('closed', closed.length),
        figure('completedOnTime', percent(inTime, completed), 'percent'),
        figure('closureDays', closure(rows)),
        figure('sentBackOnce', sentBack?.n ?? 0),
      ],
    },
    {
      kind: 'text',
      tone: 'note',
      text: [
        words.rate('actionOnTimeDefinition', inTime, completed),
        say('closureDefinition', { count: closed.length }),
      ].join('\n'),
    },
    { kind: 'heading', text: say('nowFigures', { at: words.time(input.clock()) }) },
    {
      kind: 'figures',
      items: [
        figure('openNow', count(rows, isOpen)),
        figure('overdueNow', overdue.length),
        figure('waitingNow', count(rows, (row) => row.status === 'completed')),
      ],
    },
    {
      kind: 'chart',
      title: say('raisedClosedPerMonth'),
      form: 'columns',
      labels: months.labels,
      series: [
        { name: say('raised'), values: months.count(raised.map((row) => row.createdAt.getTime())) },
        {
          name: say('closed'),
          values: months.count(closed.map((row) => row.closedAt?.getTime() ?? 0)),
        },
      ],
    },
    {
      kind: 'chart',
      title: say('overdueByPriority'),
      form: 'bars',
      labels: priorities.map((priority) => label('severity', priority)),
      series: [
        {
          name: say('overdueNow'),
          values: priorities.map((priority) => count(overdue, (row) => row.priority === priority)),
        },
      ],
    },
    {
      kind: 'table',
      title: say('bySource'),
      columns: [column('source', 'text', 3), ...basicColumns],
      rows: sources.map((source) => [
        label('actionSource', source),
        ...basics(bySource.get(source) ?? []),
      ]),
      empty: say('noRecords'),
    },
  ];
  if (input.projects.length > 1)
    blocks.push({
      kind: 'table',
      title: say('byProject'),
      columns: [
        column('project', 'reference', 2),
        ...basicColumns,
        column('closureDays', 'number', 1.5),
      ],
      rows: input.projects.map(({ id, code }) => {
        const group = byProject.get(id) ?? [];
        return [code, ...basics(group), closure(group)];
      }),
      empty: say('noRecords'),
    });
  blocks.push({
    kind: 'table',
    title: say('byPriority'),
    columns: [
      column('priority', 'text', 2),
      column('raised', 'number'),
      column('completedOnTime', 'percent', 1.5),
      column('closureDays', 'number', 1.5),
    ],
    rows: priorities.map((priority) => {
      const group = rows.filter((row) => row.priority === priority);
      return [
        label('severity', priority),
        count(group, (row) => row.raised),
        percent(...onTime(group)),
        closure(group),
      ];
    }),
    empty: say('noRecords'),
  });
  if (managed.length > 0)
    blocks.push(
      {
        kind: 'table',
        title: say('byOwner'),
        columns: [
          column('owner', 'text', 3),
          column('openNow', 'number'),
          column('overdueNow', 'number'),
          column('completed', 'number'),
          column('onTime', 'percent'),
        ],
        rows: [...byOwner]
          // Someone whose actions were only raised in the period has nothing to show here.
          .filter(([, group]) => group.some((row) => isOpen(row) || row.completed))
          .map(([id, group]) => ({ name: ownerName(input, owners.get(id)) ?? '', group }))
          .sort((a, b) => words.byName(a.name, b.name))
          .map(({ name, group }) => [
            name,
            count(group, isOpen),
            count(group, (row) => row.overdue),
            count(group, (row) => row.completed),
            percent(...onTime(group)),
          ]),
        empty: say('noRecords'),
      },
      ...words.peopleNote(managed),
    );
  return words.document('actionSummary', lines, blocks);
}

export const actionSummaryReport: ListReport<SummaryInput['filters']> = {
  key: 'actions.summary',
  scope: 'projects',
  permission: VIEW,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['actions.summary'],
  build: buildSummary,
};

// ---- Action register (US-113) ------------------------------------------------------------------

function registerConditions(input: RegisterInput): SQL | undefined {
  const { view = 'open' } = input.filters;
  const views = {
    open: () => inArray(action.status, ACTIVE),
    overdue: () => dueCondition('overdue', input.viewer.today),
    closed: () => duringPeriod(action.closedAt, input),
    raised: () => duringPeriod(action.createdAt, input),
  };
  return and(conditions(input), views[view]());
}

export const registerRows = (db: Database) =>
  db
    .select({
      id: action.id,
      number: action.number,
      projectId: action.projectId,
      title: action.title,
      type: action.type,
      priority: action.priority,
      sourceModule: action.sourceModule,
      sourceLabel: action.sourceLabel,
      ownerId: action.ownerId,
      dueOn: action.dueOn,
      status: action.status,
      completedAt: action.completedAt,
      closedAt: action.closedAt,
      voidedAt: action.voidedAt,
      areaId: action.areaId,
      locationId: action.locationId,
      workZoneId: action.workZoneId,
    })
    .from(action);
type RegisterRow = Awaited<ReturnType<typeof registerRows>>[number];

/** The columns of the register, also for the exported list (US-070). */
export async function actionCells(
  input: ReportInput<unknown>,
  rows: readonly RegisterRow[],
): Promise<ExportTable> {
  const { column, label } = listWords(input);
  const { db, company, viewer } = input;
  const [owners, placeOf] = await Promise.all([
    userSummaries(
      db,
      rows.map(({ ownerId }) => ownerId),
    ),
    placeNames(db, company.id, rows),
  ]);
  const codes = new Map(input.projects.map(({ id, code }) => [id, code]));
  return {
    columns: [
      column('reference', 'reference', 1.7),
      column('title', 'text', 3),
      column('type', 'status', 1.2),
      column('priority', 'status'),
      column('source', 'text', 2),
      column('place', 'text', 1.5),
      column('owner', 'text', 1.5),
      column('due', 'date', 1.2),
      column('daysOverdue', 'number'),
      column('status', 'status', 1.3),
      column('completedOn', 'datetime', 1.3),
      column('closedOn', 'datetime', 1.3),
    ],
    rows: rows.map((row) => [
      referenceOf(codes.get(row.projectId) ?? '', 'ACT', row.number),
      row.title,
      label('actionType', row.type),
      label('severity', row.priority),
      row.sourceModule === 'manual' ? label('actionSource', 'manual') : row.sourceLabel,
      placeOf(row),
      ownerName(input, owners.get(row.ownerId)),
      row.dueOn,
      ACTIVE.includes(row.status) && row.dueOn < viewer.today
        ? daysBetween(row.dueOn, viewer.today)
        : null,
      label('actionListStatus', row.status),
      row.completedAt?.getTime() ?? null,
      row.closedAt?.getTime() ?? null,
    ]),
  };
}

async function buildRegister(input: RegisterInput) {
  const words = listWords(input);
  const { say } = words;
  const { db } = input;
  const { view = 'open' } = input.filters;
  const rows = await allRows(action.id, (after, limit) => registerRows(db)
      .where(and(registerConditions(input), after))
      .orderBy(asc(action.id))
      .limit(limit)
      .all(),
  );
  rows.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.number - b.number);
  const [cells, lines] = await Promise.all([actionCells(input, rows), filterLines(input)]);
  const views = {
    open: 'viewOpen',
    overdue: 'viewOverdue',
    closed: 'viewClosed',
    raised: 'viewRaised',
  } as const;
  const isNow = view === 'open' || view === 'overdue';
  return words.document(
    'actionRegister',
    [words.filter('view', say(views[view])), ...lines],
    [
      ...(isNow ? [words.note('nowOnly', { at: words.time(input.clock()) })] : []),
      { kind: 'figures', items: [words.figure('total', rows.length)] },
      {
        kind: 'table',
        title: say('register'),
        ...cells,
        links: rows.map((row) => `/projects/${row.projectId}/actions/${row.id}`),
        empty: say('noRecords'),
      },
    ],
    !isNow,
  );
}

export const actionRegisterReport: ListReport<RegisterInput['filters']> = {
  key: 'actions.register',
  scope: 'projects',
  permission: VIEW,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['actions.register'],
  count: async (input) => {
    const row = await input.db
      .select({ n: sql<number>`count(*)` })
      .from(action)
      .where(registerConditions(input))
      .get();
    return row?.n ?? 0;
  },
  build: buildRegister,
};
