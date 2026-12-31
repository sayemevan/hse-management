import {
  addIsoDays,
  EXPIRY_WARNING_DAYS,
  localized,
  REPORT_FILTERS,
  type ReportBlock,
  type ReportColumn,
  type ReportFilterValues,
  type ReviewState,
  RISK_BAND_KEYS,
  riskAssessmentReference,
} from '@hse/shared';
import { and, asc, eq, isNull, type SQL, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import { seenRows } from '../../platform/dashboard';
import {
  allRows,
  type ExportTable,
  forIds,
  inPlace,
  isOneOf,
  type ListReport,
  listWords,
  projectsOf,
  type ReportInput,
} from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { userNames } from '../identity';
import { placeName, placeNames } from '../project';
import { riskAssessment, riskAssessmentHazard } from './risk-assessment.schema';
import { riskAssessmentVisibility } from './risk-assessment.service';

const VIEW = 'projects.risk_assessments.view';

type Filters = ReportFilterValues<'risk_assessments.register'>;
type Input = ReportInput<Filters>;

/** The last day of "review due soon". */
const soonUntil = (input: ReportInput<unknown>) => addIsoDays(input.viewer.today, EXPIRY_WARNING_DAYS);

function stateOf(input: ReportInput<unknown>, reviewDueOn: string | null): ReviewState {
  if (reviewDueOn === null || reviewDueOn > soonUntil(input)) return 'valid';
  return reviewDueOn < input.viewer.today ? 'overdue' : 'soon';
}

function reviewIs(input: Input, state: ReviewState | undefined): SQL | undefined {
  const { reviewDueOn } = riskAssessment;
  switch (state) {
    case undefined:
      return undefined;
    case 'overdue':
      return sql`${reviewDueOn} < ${input.viewer.today}`;
    case 'soon':
      return sql`${reviewDueOn} between ${input.viewer.today} and ${soonUntil(input)}`;
    case 'valid':
      return sql`(${reviewDueOn} is null or ${reviewDueOn} > ${soonUntil(input)})`;
  }
}

/** The approved revision in force of each assessment. A draft never, whoever asks (US-114). */
function conditions(input: Input): SQL | undefined {
  const { filters, company, viewer } = input;
  const seen = seenRows(projectsOf(input), riskAssessment.projectId, VIEW, (granted) =>
    riskAssessmentVisibility(viewer.userId, granted),
  );
  return and(
    eq(riskAssessment.companyId, company.id),
    eq(riskAssessment.status, 'approved'),
    isNull(riskAssessment.cancelledAt),
    isNull(riskAssessment.retiredAt),
    seen ?? sql`0`,
    filters.kind ? eq(riskAssessment.kind, filters.kind) : undefined,
    isOneOf(riskAssessment.highestResidual, filters.band),
    reviewIs(input, filters.review),
    inPlace(riskAssessment, filters.place),
  );
}

/** The band names of each assessment's own matrix version, as kept with its ratings. */
async function bandNames(input: ReportInput<unknown>, ids: readonly string[]) {
  const rows = await forIds(ids, (group) =>
    input.db
      .selectDistinct({
        assessmentId: riskAssessmentHazard.assessmentId,
        initialBand: riskAssessmentHazard.initialBand,
        initialLabel: riskAssessmentHazard.initialBandLabel,
        residualBand: riskAssessmentHazard.residualBand,
        residualLabel: riskAssessmentHazard.residualBandLabel,
      })
      .from(riskAssessmentHazard)
      .where(inJson(riskAssessmentHazard.assessmentId, group))
      .all(),
  );
  const names = new Map<string, string>();
  for (const row of rows)
    for (const [band, text] of [
      [row.initialBand, row.initialLabel],
      [row.residualBand, row.residualLabel],
    ] as const)
      if (band && text) names.set(`${row.assessmentId} ${band}`, localized(text, input.language));
  return names;
}

export const registerRows = (db: Database) =>
  db
    .select({
      id: riskAssessment.id,
      projectId: riskAssessment.projectId,
      number: riskAssessment.number,
      revision: riskAssessment.revision,
      kind: riskAssessment.kind,
      title: riskAssessment.title,
      areaId: riskAssessment.areaId,
      locationId: riskAssessment.locationId,
      workZoneId: riskAssessment.workZoneId,
      ownerId: riskAssessment.ownerId,
      before: riskAssessment.highestInitial,
      after: riskAssessment.highestResidual,
      approvedAt: riskAssessment.approvedAt,
      reviewDueOn: riskAssessment.reviewDueOn,
      status: riskAssessment.status,
      cancelledAt: riskAssessment.cancelledAt,
      retiredAt: riskAssessment.retiredAt,
      reviewStartedAt: riskAssessment.reviewStartedAt,
    })
    .from(riskAssessment);
type RegisterRow = Awaited<ReturnType<typeof registerRows>>[number];

const REVIEW_STATES = {
  valid: 'reviewValid',
  soon: 'reviewSoon',
  overdue: 'reviewOverdue',
} as const;

/** The columns of the register, also for the exported list (US-070). */
export async function riskCells(
  input: ReportInput<unknown>,
  rows: readonly RegisterRow[],
  /** The last column; the register has only assessments in force. */
  state: { column: ReportColumn; of: (row: RegisterRow) => string } | null = null,
): Promise<ExportTable> {
  const words = listWords(input);
  const { say, column, label } = words;
  const { db, company } = input;
  const [names, placeOf, bands] = await Promise.all([
    userNames(
      db,
      rows.map(({ ownerId }) => ownerId),
    ),
    placeNames(db, company.id, rows),
    bandNames(
      input,
      rows.map(({ id }) => id),
    ),
  ]);
  const codes = new Map(input.projects.map(({ id, code }) => [id, code]));
  const band = (id: string, value: RegisterRow['after']) =>
    value && (bands.get(`${id} ${value}`) ?? label('riskBand', value));
  return {
    columns: [
      column('reference', 'reference', 1.8),
      column('title', 'text', 3),
      column('kind', 'status', 1.6),
      column('place', 'text', 1.7),
      column('owner', 'text', 1.5),
      column('riskBefore', 'status', 1.2),
      column('riskAfter', 'status', 1.2),
      column('approvedOn', 'date', 1.3),
      column('reviewDue', 'date', 1.3),
      state?.column ?? column('state', 'status', 1.4),
    ],
    rows: rows.map((row) => [
      riskAssessmentReference(codes.get(row.projectId) ?? '', row.number, row.revision),
      row.title,
      label('riskKind', row.kind),
      placeOf(row),
      names.get(row.ownerId) ?? null,
      band(row.id, row.before),
      band(row.id, row.after),
      row.approvedAt && words.day(row.approvedAt),
      row.reviewDueOn,
      state?.of(row) ?? say(REVIEW_STATES[stateOf(input, row.reviewDueOn)]),
    ]),
  };
}

async function build(input: Input) {
  const words = listWords(input);
  const { say, figure, label } = words;
  const { db, company, filters } = input;
  const rows = await allRows(riskAssessment.id, (after, limit) => registerRows(db)
      .where(and(conditions(input), after))
      .orderBy(asc(riskAssessment.id))
      .limit(limit)
      .all(),
  );
  const codes = new Map(input.projects.map(({ id, code }) => [id, code]));
  const code = (projectId: string) => codes.get(projectId) ?? '';
  rows.sort(
    (a, b) => words.byName(code(a.projectId), code(b.projectId)) || a.number - b.number,
  );
  const [cells, place] = await Promise.all([
    riskCells(input, rows),
    placeName(db, company.id, input.projects[0]?.id, filters.place),
  ]);
  const inState = (state: ReviewState) =>
    rows.filter((row) => stateOf(input, row.reviewDueOn) === state).length;
  const order = [...RISK_BAND_KEYS].reverse();

  const blocks: ReportBlock[] = [
    words.note('asOf', { at: words.time(input.clock()) }),
    words.note('riskCoverage'),
    {
      kind: 'figures',
      items: [
        figure('total', rows.length),
        figure('reviewOverdue', inState('overdue')),
        figure('reviewSoon', inState('soon')),
        figure(
          'highResidual',
          rows.filter(({ after }) => after === 'high' || after === 'critical').length,
        ),
      ],
    },
    {
      kind: 'chart',
      title: say('remainingRisk'),
      form: 'bars',
      labels: order.map((value) => label('riskBand', value)),
      series: [
        {
          name: say('total'),
          values: order.map((value) => rows.filter(({ after }) => after === value).length),
        },
      ],
    },
    {
      kind: 'table',
      title: say('register'),
      ...cells,
      links: rows.map((row) => `/projects/${row.projectId}/risk-assessments/${row.id}`),
      empty: say('noRecords'),
    },
  ];
  return words.document(
    'riskRegister',
    [
      words.filterOf('kind', 'riskKind', filters.kind),
      words.filterOf('remainingRisk', 'riskBand', filters.band),
      filters.review ? words.filter('state', say(REVIEW_STATES[filters.review])) : null,
      words.filter('place', place, filters.place !== undefined),
    ],
    blocks,
    false,
  );
}

/** US-114: how the assessments in force stand now; it has no period. */
export const riskAssessmentRegisterReport: ListReport<Filters> = {
  key: 'risk_assessments.register',
  scope: 'projects',
  permission: VIEW,
  period: false,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['risk_assessments.register'],
  count: async (input) => {
    const row = await input.db
      .select({ n: sql<number>`count(*)` })
      .from(riskAssessment)
      .where(conditions(input))
      .get();
    return row?.n ?? 0;
  },
  build,
};
