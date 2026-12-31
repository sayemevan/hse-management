import {
  effectivePermitStatus,
  PERMIT_CATEGORIES,
  permitDisplayStatus,
  type PermitReportStatus,
  permitText,
  REPORT_FILTERS,
  type ReportBlock,
  type ReportFilterValues,
  type ReportValue,
  zonedDayStart,
} from '@hse/shared';
import { and, asc, eq, isNotNull, isNull, ne, or, type SQL, sql } from 'drizzle-orm';

import { activityEntry } from '../../platform/activity';
import type { Database } from '../../database/client';
import { seenRows } from '../../platform/dashboard';
import {
  allRows,
  duringPeriod,
  type ExportTable,
  forIds,
  groupBy,
  inPlace,
  isOneOf,
  type ListReport,
  listWords,
  median,
  periodInstants,
  projectsOf,
  referenceOf,
  ReportMonths,
  type ReportInput,
  round,
} from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { userNames } from '../identity';
import { placeName, placeNames } from '../project';
import {
  permit,
  permitApproval,
  permitSuspension,
  permitTemplate,
  permitTemplateVersion,
} from './permit.schema';
import { permitFilter, permitVisibility } from './permit.service';

const VIEW = 'projects.permits.view';
const HOUR_MS = 3_600_000;

type SummaryInput = ReportInput<ReportFilterValues<'permits.summary'>>;
type RegisterInput = ReportInput<ReportFilterValues<'permits.register'>>;

const timeOf = (input: ReportInput<unknown>) => ({
  now: input.clock(),
  dayStart: zonedDayStart(input.viewer.today, input.company.timeZone),
});

/** The status people see, as a condition: past its end a permit is Expired at once (T-107). */
function hasStatus(status: PermitReportStatus, now: number): SQL | undefined {
  if (status === 'cancelled') return isNotNull(permit.cancelledAt);
  const kept = isNull(permit.cancelledAt);
  if (status === 'rejected') return and(kept, isNotNull(permit.rejectedAt));
  const running = sql`${permit.endsAt} > ${now}`;
  const active = eq(permit.status, 'active');
  const matches: Record<Exclude<PermitReportStatus, 'cancelled' | 'rejected'>, SQL | undefined> = {
    pending: eq(permit.status, 'pending'),
    approved: and(eq(permit.status, 'approved'), running),
    inForce: and(active, running, eq(permit.suspended, false)),
    suspended: and(active, running, eq(permit.suspended, true)),
    expired: or(
      eq(permit.status, 'expired'),
      and(sql`${permit.status} in ('approved', 'active')`, sql`${permit.endsAt} <= ${now}`),
    ),
    closed: eq(permit.status, 'closed'),
  };
  return and(kept, isNull(permit.rejectedAt), matches[status]);
}

/** The permits of the list this person sees, in the chosen projects. Never a draft. */
function conditions(input: SummaryInput | RegisterInput): SQL | undefined {
  const { filters, company, viewer } = input;
  const seen = seenRows(projectsOf(input), permit.projectId, VIEW, (granted) =>
    permitVisibility(viewer.userId, granted),
  );
  const statuses = (filters.status?.split(',') ?? []) as PermitReportStatus[];
  return and(
    eq(permit.companyId, company.id),
    ne(permit.status, 'draft'),
    seen ?? sql`0`,
    isOneOf(permit.category, filters.category),
    filters.template ? eq(permit.templateId, filters.template) : undefined,
    inPlace(permit, filters.place),
    statuses.length > 0
      ? or(...statuses.map((status) => hasStatus(status, input.clock())))
      : undefined,
  );
}

async function filterLines(input: SummaryInput | RegisterInput) {
  const { db, company, filters, language } = input;
  const { filter, filterOf } = listWords(input);
  const [template, place] = await Promise.all([
    filters.template
      ? db
          .select({ en: permitTemplate.nameEn, ar: permitTemplate.nameAr })
          .from(permitTemplate)
          .where(
            and(eq(permitTemplate.id, filters.template), eq(permitTemplate.companyId, company.id)),
          )
          .get()
      : undefined,
    placeName(db, company.id, input.projects[0]?.id, filters.place),
  ]);
  return [
    filterOf('category', 'permitCategory', filters.category),
    filter('template', template && permitText(template, language), filters.template !== undefined),
    filter('place', place, filters.place !== undefined),
    filterOf('status', 'permitStatus', filters.status),
  ];
}

// ---- Permit summary (US-067) -------------------------------------------------------------------

async function buildSummary(input: SummaryInput) {
  const words = listWords(input);
  const { say, column, figure, label } = words;
  const { db } = input;
  const rows = await allRows(permit.id, (after, limit) =>
    db
      .select({
        id: permit.id,
        projectId: permit.projectId,
        versionId: permit.templateVersionId,
        category: permit.category,
        status: permit.status,
        submittedAt: permit.submittedAt,
        approvedAt: permit.approvedAt,
        cancelledAt: permit.cancelledAt,
        rejectedAt: permit.rejectedAt,
        extensions: permit.extensionCount,
        expiredOpen: sql<number>`coalesce(${permitFilter('expired_open', timeOf(input))}, 0)`,
      })
      .from(permit)
      .where(and(conditions(input), duringPeriod(permit.submittedAt, input), after))
      .orderBy(asc(permit.id))
      .limit(limit)
      .all(),
  );
  type Row = (typeof rows)[number];
  const [suspensions, steps, lines] = await Promise.all([
    forIds(
      rows.map(({ id }) => id),
      (ids) =>
        db
          .select({ id: permitSuspension.permitId, n: sql<number>`count(*)` })
          .from(permitSuspension)
          .where(inJson(permitSuspension.permitId, ids))
          .groupBy(permitSuspension.permitId)
          .all(),
    ),
    stepRows(input, rows),
    filterLines(input),
  ]);
  const stops = new Map(suspensions.map(({ id, n }) => [id, n]));
  // Rejected and cancelled permits stand on their own lines only (US-067 FR-2).
  const kept = (row: Row) => row.cancelledAt === null && row.rejectedAt === null;
  const count = (group: readonly Row[], is: (row: Row) => boolean) => group.filter(is).length;
  const approved = (row: Row) => kept(row) && row.approvedAt !== null;
  const rejected = (row: Row) => row.cancelledAt === null && row.rejectedAt !== null;
  const expiredOpen = (row: Row) => row.expiredOpen === 1;
  const facts = (group: readonly Row[]) => [
    group.length,
    count(group, approved),
    count(group, rejected),
    count(group, expiredOpen),
    group.filter(kept).reduce((sum, row) => sum + (stops.get(row.id) ?? 0), 0),
  ];
  const factColumns = [
    column('submitted', 'number'),
    column('approved', 'number'),
    column('rejected', 'number'),
    column('expiredOpen', 'number', 1.5),
    column('suspensionCount', 'number'),
  ];
  const byCategory = groupBy(rows, (row) => row.category);
  const byProject = groupBy(rows, (row) => row.projectId);
  const categories = PERMIT_CATEGORIES.filter((category) => byCategory.has(category));
  const months = new ReportMonths(input);

  const blocks: ReportBlock[] = [
    words.note('permitCoverage'),
    {
      kind: 'figures',
      items: [
        figure('submitted', rows.length),
        figure('approved', count(rows, approved)),
        figure('rejected', count(rows, rejected)),
        figure('cancelledCount', count(rows, (row) => row.cancelledAt !== null)),
        figure('closed', count(rows, (row) => kept(row) && row.status === 'closed')),
        figure('expiredOpen', count(rows, expiredOpen)),
        figure('suspendedOnce', count(rows, (row) => kept(row) && stops.has(row.id))),
        figure('extended', count(rows, (row) => kept(row) && row.extensions > 0)),
      ],
    },
    {
      kind: 'chart',
      title: say('byCategory'),
      form: 'bars',
      labels: categories.map((category) => label('permitCategory', category)),
      series: [
        {
          name: say('submitted'),
          values: categories.map((category) => byCategory.get(category)?.length ?? 0),
        },
      ],
    },
    {
      kind: 'chart',
      title: say('submittedPerMonth'),
      form: 'columns',
      labels: months.labels,
      series: [
        {
          name: say('submitted'),
          values: months.count(rows.map((row) => row.submittedAt?.getTime() ?? 0)),
        },
      ],
    },
    {
      kind: 'table',
      title: say('byCategory'),
      columns: [column('category', 'text', 2), ...factColumns],
      rows: categories.map((category) => [
        label('permitCategory', category),
        ...facts(byCategory.get(category) ?? []),
      ]),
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
  blocks.push(
    {
      kind: 'table',
      title: say('approvalSteps'),
      columns: [
        column('step', 'text', 3),
        column('decisions', 'number'),
        column('medianWait', 'number', 1.5),
        column('longestWait', 'number', 1.5),
        column('changesRequested', 'number', 1.5),
        column('rejected', 'number'),
      ],
      rows: steps,
      empty: say('noDecisions'),
    },
    words.note('approvalStepsNote'),
  );
  return words.document('permitSummary', lines, blocks);
}

/**
 * Approval by step, never by person. A step's turn comes when the permit is submitted, or when the
 * step before it was approved. Every round counts, also one that was sent back or withdrawn.
 */
async function stepRows(
  input: SummaryInput,
  permits: readonly { id: string; versionId: string }[],
): Promise<ReportValue[][]> {
  const { db, language } = input;
  const words = listWords(input);
  const [decisions, submits, versions] = await Promise.all([
    forIds(
      permits.map(({ id }) => id),
      (ids) =>
        db
          .select({
            permitId: permitApproval.permitId,
            key: permitApproval.stepKey,
            index: permitApproval.stepIndex,
            round: permitApproval.round,
            decision: permitApproval.decision,
            at: permitApproval.decidedAt,
          })
          .from(permitApproval)
          .where(inJson(permitApproval.permitId, ids))
          .all(),
    ),
    forIds(
      permits.map(({ id }) => id),
      (ids) =>
        db
          .select({
            permitId: activityEntry.entityId,
            round: sql<number>`json_extract(${activityEntry.snapshot}, '$.round')`,
            at: activityEntry.occurredAt,
          })
          .from(activityEntry)
          .where(
            and(
              eq(activityEntry.companyId, input.company.id),
              eq(activityEntry.entityType, 'permit'),
              eq(activityEntry.action, 'permit.submitted'),
              inJson(activityEntry.entityId, ids),
            ),
          )
          .all(),
    ),
    forIds(
      permits.map(({ versionId }) => versionId),
      (ids) =>
        db
          .select({ id: permitTemplateVersion.id, content: permitTemplateVersion.content })
          .from(permitTemplateVersion)
          .where(inJson(permitTemplateVersion.id, ids))
          .all(),
    ),
  ]);
  const names = new Map(
    versions.flatMap(({ id, content }) =>
      content.steps.map((step) => [`${id} ${step.key}`, permitText(step.name, language)] as const),
    ),
  );
  const versionOf = new Map(permits.map(({ id, versionId }) => [id, versionId]));
  // `permit round step`: when this step was reached.
  const turns = new Map<string, number>();
  for (const { permitId, round: n, at } of submits)
    turns.set(`${permitId} ${String(n)} 0`, at.getTime());
  for (const { permitId, round: n, index, decision, at } of decisions)
    if (decision === 'approved')
      turns.set(`${permitId} ${String(n)} ${String(index + 1)}`, at.getTime());

  const groups = groupBy(
    decisions,
    ({ permitId, key, index }) =>
      names.get(`${versionOf.get(permitId) ?? ''} ${key}`) ?? String(index + 1),
  );
  return [...groups]
    .map(([name, group]) => ({
      name,
      group,
      order: Math.min(...group.map(({ index }) => index)),
    }))
    .sort((a, b) => a.order - b.order || words.byName(a.name, b.name))
    .map(({ name, group }) => {
      const waits = group.flatMap(({ permitId, round: n, index, at }) => {
        const since = turns.get(`${permitId} ${String(n)} ${String(index)}`);
        return since === undefined ? [] : [(at.getTime() - since) / HOUR_MS];
      });
      return [
        name,
        group.length,
        round(median(waits)),
        waits.length > 0 ? round(waits.reduce((a, b) => Math.max(a, b), 0)) : null,
        group.filter(({ decision }) => decision === 'changes_requested').length,
        group.filter(({ decision }) => decision === 'rejected').length,
      ];
    });
}

export const permitSummaryReport: ListReport<SummaryInput['filters']> = {
  key: 'permits.summary',
  scope: 'projects',
  permission: VIEW,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['permits.summary'],
  build: buildSummary,
};

// ---- Permit register (US-067) ------------------------------------------------------------------

/** Valid on any day of the period, or one of the quick choices, which show how things are now. */
function registerConditions(input: RegisterInput): SQL | undefined {
  const { view = 'all' } = input.filters;
  const { start, end } = periodInstants(input);
  return and(
    conditions(input),
    view === 'all'
      ? and(sql`${permit.startsAt} < ${end}`, sql`${permit.endsAt} > ${start}`)
      : permitFilter(view, timeOf(input)),
  );
}

export const registerRows = (db: Database) =>
  db
    .select({
      id: permit.id,
      number: permit.number,
      projectId: permit.projectId,
      category: permit.category,
      templateEn: permitTemplate.nameEn,
      templateAr: permitTemplate.nameAr,
      description: permit.description,
      areaId: permit.areaId,
      locationId: permit.locationId,
      workZoneId: permit.workZoneId,
      startsAt: permit.startsAt,
      endsAt: permit.endsAt,
      requesterId: permit.requesterId,
      personInChargeId: permit.personInChargeId,
      contractor: permit.contractor,
      status: permit.status,
      suspended: permit.suspended,
      reviewStartedAt: permit.reviewStartedAt,
      expiredAt: permit.expiredAt,
      cancelledAt: permit.cancelledAt,
      rejectedAt: permit.rejectedAt,
      activatedAt: permit.activatedAt,
      closedAt: permit.closedAt,
    })
    .from(permit)
    .innerJoin(permitTemplate, eq(permitTemplate.id, permit.templateId));
type RegisterRow = Awaited<ReturnType<typeof registerRows>>[number];

/** The columns of the register, also for the exported list (US-070). */
export async function permitCells(
  input: ReportInput<unknown>,
  rows: readonly RegisterRow[],
): Promise<ExportTable> {
  const { column, label } = listWords(input);
  const { db, company, language } = input;
  const now = input.clock();
  const [names, placeOf] = await Promise.all([
    userNames(
      db,
      rows.flatMap((row) => [row.requesterId, row.personInChargeId ?? row.requesterId]),
    ),
    placeNames(db, company.id, rows),
  ]);
  const codes = new Map(input.projects.map(({ id, code }) => [id, code]));
  const statusOf = (row: (typeof rows)[number]) =>
    label(
      'permitStatus',
      permitDisplayStatus({
        cancelled: row.cancelledAt !== null,
        rejected: row.rejectedAt !== null,
        effectiveStatus: effectivePermitStatus(
          { status: row.status, endsAt: row.endsAt?.getTime() ?? now + 1 },
          now,
        ),
        expiredAt: row.expiredAt?.getTime() ?? null,
        suspended: row.suspended,
        underReview: row.reviewStartedAt !== null,
      }),
    );
  return {
    columns: [
      column('reference', 'reference', 1.7),
      column('category', 'status', 1.2),
      column('template', 'text', 1.4),
      column('work', 'text', 2.4),
      column('place', 'text', 1.6),
      column('starts', 'datetime', 1.3),
      column('ends', 'datetime', 1.3),
      column('requester', 'text', 1.3),
      column('personInCharge', 'text', 1.3),
      column('contractor', 'text', 1.3),
      column('status', 'status', 1.2),
      column('activatedAt', 'datetime', 1.3),
      column('closedOn', 'datetime', 1.3),
    ],
    rows: rows.map((row) => [
      referenceOf(codes.get(row.projectId) ?? '', 'PTW', row.number),
      label('permitCategory', row.category),
      permitText({ en: row.templateEn, ar: row.templateAr }, language),
      row.description,
      placeOf(row),
      row.startsAt?.getTime() ?? null,
      row.endsAt?.getTime() ?? null,
      names.get(row.requesterId) ?? null,
      names.get(row.personInChargeId ?? '') ?? null,
      row.contractor,
      statusOf(row),
      row.activatedAt?.getTime() ?? null,
      row.closedAt?.getTime() ?? null,
    ]),
  };
}

async function buildRegister(input: RegisterInput) {
  const words = listWords(input);
  const { say } = words;
  const { db, filters } = input;
  const now = input.clock();
  const rows = await allRows(permit.id, (after, limit) => registerRows(db)
      .where(and(registerConditions(input), after))
      .orderBy(asc(permit.id))
      .limit(limit)
      .all(),
  );
  rows.sort(
    (a, b) => (a.startsAt?.getTime() ?? 0) - (b.startsAt?.getTime() ?? 0) || a.number - b.number,
  );
  const [cells, lines] = await Promise.all([permitCells(input, rows), filterLines(input)]);
  const { view = 'all' } = filters;
  const views = { all: 'viewAll', in_force: 'viewInForce', expired_open: 'expiredOpen' } as const;
  return words.document(
    'permitRegister',
    [view === 'all' ? null : words.filter('view', say(views[view])), ...lines],
    [
      view === 'all'
        ? words.note('registerCoverage')
        : words.note('nowOnly', { at: words.time(now) }),
      {
        kind: 'figures',
        items: [words.figure('total', rows.length)],
      },
      {
        kind: 'table',
        title: say('register'),
        ...cells,
        links: rows.map((row) => `/projects/${row.projectId}/permits/${row.id}`),
        empty: say('noRecords'),
      },
    ],
    view === 'all',
  );
}

export const permitRegisterReport: ListReport<RegisterInput['filters']> = {
  key: 'permits.register',
  scope: 'projects',
  permission: VIEW,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['permits.register'],
  count: async (input) => {
    const row = await input.db
      .select({ n: sql<number>`count(*)` })
      .from(permit)
      .where(registerConditions(input))
      .get();
    return row?.n ?? 0;
  },
  build: buildRegister,
};
