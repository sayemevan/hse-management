import {
  addIsoDays,
  CERTIFICATE_TYPES,
  expiryState,
  type RecordKind,
  REPORT_FILTERS,
  type ReportBlock,
  type ReportFilterValues,
  reportList,
  WORKFORCE_CATEGORIES,
  zonedDayStart,
} from '@hse/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';

import { seenRows } from '../../platform/dashboard';
import {
  allRows,
  groupBy,
  type ListReport,
  listWords,
  projectsOf,
  type ReportInput,
} from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { project } from '../project';
import { latestMedical } from './compliance';
import { countedKinds, currentAssignment } from './workforce.repository';
import {
  workforceAssignment,
  workforceListItem,
  workforceMember,
  workforceRecord,
} from './workforce.schema';

const PERSONAL = 'workforce.personal.view';
const POSITIONS = 20;
const ARABIC = /[\u0600-\u06ff]/;

/** The name in the reader's language when the profile has both scripts (O-81). */
function personName(row: { fullName: string; altName: string | null }, language: string): string {
  if (!row.altName) return row.fullName;
  return (language === 'ar') === ARABIC.test(row.altName) ? row.altName : row.fullName;
}

/** The current projects of people; for chosen projects only those, never the others. */
async function assignmentsOf(input: ReportInput<unknown>) {
  const { db, company, viewer } = input;
  const seen =
    input.projects.length > 0
      ? (seenRows(projectsOf(input), workforceAssignment.projectId, 'projects.workforce.view') ??
        sql`0`)
      : undefined;
  return allRows(workforceAssignment.id, (after, limit) =>
    db
      .select({
        id: workforceAssignment.id,
        memberId: workforceAssignment.workforceMemberId,
        projectId: project.id,
        code: project.code,
        name: project.name,
      })
      .from(workforceAssignment)
      .innerJoin(project, eq(project.id, workforceAssignment.projectId))
      .where(
        and(
          eq(workforceAssignment.companyId, company.id),
          currentAssignment(viewer.today),
          seen,
          after,
        ),
      )
      .orderBy(asc(workforceAssignment.id))
      .limit(limit)
      .all(),
  );
}

const peopleOf = (input: ReportInput<unknown>) =>
  allRows(workforceMember.id, (after, limit) =>
    input.db
      .select({
        id: workforceMember.id,
        fullName: workforceMember.fullName,
        altName: workforceMember.altName,
        employeeId: workforceMember.employeeId,
        employer: workforceMember.employer,
        category: workforceMember.category,
        status: workforceMember.status,
        createdAt: workforceMember.createdAt,
        positionId: workforceMember.jobPositionId,
        position: workforceListItem.name,
        positionSeed: workforceListItem.seedKey,
      })
      .from(workforceMember)
      .innerJoin(workforceListItem, eq(workforceListItem.id, workforceMember.jobPositionId))
      .where(
        and(
          eq(workforceMember.companyId, input.company.id),
          isNull(workforceMember.archivedAt),
          after,
        ),
      )
      .orderBy(asc(workforceMember.id))
      .limit(limit)
      .all(),
  );

// ---- Workforce summary (US-114) ----------------------------------------------------------------

type SummaryInput = ReportInput<ReportFilterValues<'workforce.summary'>>;

async function buildSummary(input: SummaryInput) {
  const words = listWords(input);
  const { say, column, figure, label } = words;
  const [people, assignments] = await Promise.all([peopleOf(input), assignmentsOf(input)]);
  type Person = (typeof people)[number];
  const byId = new Map(people.map((person) => [person.id, person]));
  const inStatus = (group: readonly Person[], status: Person['status']) =>
    group.filter((person) => person.status === status).length;
  const recently = zonedDayStart(addIsoDays(input.viewer.today, -29), input.company.timeZone);
  const assigned = new Set(assignments.map(({ memberId }) => memberId));
  const columns = [column('people', 'number'), column('active', 'number')];
  const facts = (group: readonly Person[]) => [group.length, inStatus(group, 'active')];

  const projects = [...groupBy(assignments, ({ projectId }) => projectId).values()]
    .map((group) => ({
      code: group[0]?.code ?? '',
      name: group[0]?.name ?? '',
      people: [...new Set(group.map(({ memberId }) => memberId))].flatMap(
        (id) => byId.get(id) ?? [],
      ),
    }))
    .filter((item) => item.people.length > 0)
    .sort((a, b) => words.byName(a.code, b.code));
  const ranked = (keyOf: (person: Person) => string) =>
    [...groupBy(people, keyOf).values()].sort(
      (a, b) =>
        b.length - a.length ||
        words.byName(a[0] ? keyOf(a[0]) : '', b[0] ? keyOf(b[0]) : ''),
    );
  const positionName = (person: Person | undefined) =>
    person?.positionSeed ? label('workforceSeed', person.positionSeed) : (person?.position ?? '');
  const positions = ranked(({ positionId }) => positionId);
  const others = positions.slice(POSITIONS).flat();

  const blocks: ReportBlock[] = [
    words.note('asOf', { at: words.time(input.clock()) }),
    {
      kind: 'figures',
      items: [
        figure('total', people.length),
        figure('active', inStatus(people, 'active')),
        figure('onLeave', inStatus(people, 'on_leave')),
        figure('suspendedPeople', inStatus(people, 'suspended')),
        figure(
          'addedRecently',
          people.filter(({ createdAt }) => createdAt.getTime() >= recently).length,
        ),
        figure('notAssigned', people.filter(({ id }) => !assigned.has(id)).length),
      ],
    },
    {
      kind: 'chart',
      title: say('peopleByCategory'),
      form: 'bars',
      labels: WORKFORCE_CATEGORIES.map((category) => label('workforceCategory', category)),
      series: [
        {
          name: say('people'),
          values: WORKFORCE_CATEGORIES.map(
            (category) => people.filter((person) => person.category === category).length,
          ),
        },
      ],
    },
    {
      kind: 'table',
      title: say('byProject'),
      columns: [column('project', 'reference', 1.5), column('name', 'text', 3), ...columns],
      rows: projects.map((item) => [item.code, item.name, ...facts(item.people)]),
      empty: say('noRecords'),
    },
    words.note('twoProjects'),
    {
      kind: 'table',
      title: say('byEmployer'),
      columns: [column('employer', 'text', 4), ...columns],
      rows: ranked(({ employer }) => employer.trim()).map((group) => [
        group[0]?.employer.trim() ?? '',
        ...facts(group),
      ]),
      empty: say('noRecords'),
    },
    {
      kind: 'table',
      title: say('byPosition'),
      columns: [column('position', 'text', 4), ...columns],
      rows: [
        ...positions.slice(0, POSITIONS).map((group) => [positionName(group[0]), ...facts(group)]),
        ...(others.length > 0 ? [[say('others'), ...facts(others)]] : []),
      ],
      empty: say('noRecords'),
    },
  ];
  return words.document('workforceSummary', [], blocks, false);
}

export const workforceSummaryReport: ListReport<SummaryInput['filters']> = {
  key: 'workforce.summary',
  scope: 'company',
  permission: 'workforce.view',
  period: false,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['workforce.summary'],
  build: buildSummary,
};

// ---- Certification and medical status (US-114) -------------------------------------------------

type ComplianceInput = ReportInput<ReportFilterValues<'workforce.compliance'>>;
type State = 'valid' | 'expiring' | 'expired';
const STATES = ['valid', 'expiring', 'expired'] as const satisfies readonly State[];

const seesPersonal = (input: ReportInput<unknown>) => input.viewer.company.has(PERSONAL);

/** O-86, O-339: medical dates and personal documents only for readers of personal data. */
function kindsOf(input: ComplianceInput): RecordKind[] {
  const wanted = input.filters.kind?.split(',');
  return countedKinds(seesPersonal(input))
    .filter((kind) => seesPersonal(input) || kind !== 'medical')
    .filter((kind) => wanted?.includes(kind) ?? true);
}

/**
 * The records that count for "Needs attention": current ones, and of the medical checks only the
 * latest. No result, restriction or number is read.
 */
async function complianceRows(input: ComplianceInput) {
  const { db, company, viewer } = input;
  const [people, assignments] = await Promise.all([peopleOf(input), assignmentsOf(input)]);
  const codes = new Map<string, Set<string>>();
  for (const { memberId, code } of assignments)
    codes.set(memberId, (codes.get(memberId) ?? new Set()).add(code));
  const shown = new Map(
    people
      .filter(({ id }) => input.projects.length === 0 || codes.has(id))
      .map((person) => [person.id, person]),
  );
  const kinds = kindsOf(input);
  const records = await allRows(workforceRecord.id, (after, limit) =>
    db
      .select({
        id: workforceRecord.id,
        memberId: workforceRecord.workforceMemberId,
        kind: workforceRecord.kind,
        type: sql<
          string | null
        >`case when ${workforceRecord.kind} = 'medical' then null else ${workforceRecord.type} end`,
        name: sql<
          string | null
        >`case when ${workforceRecord.kind} = 'medical' then null else ${workforceRecord.name} end`,
        issuedOn: workforceRecord.issuedOn,
        createdAt: workforceRecord.createdAt,
        voidedAt: workforceRecord.voidedAt,
        replacedAt: workforceRecord.replacedAt,
        expiresOn: workforceRecord.expiresOn,
      })
      .from(workforceRecord)
      .where(
        and(
          eq(workforceRecord.companyId, company.id),
          isNull(workforceRecord.voidedAt),
          inJson(workforceRecord.kind, kinds),
          after,
        ),
      )
      .orderBy(asc(workforceRecord.id))
      .limit(limit)
      .all(),
  );
  const medical = new Set(
    [...groupBy(records.filter(({ kind }) => kind === 'medical'), (row) => row.memberId).values()]
      // The rule of the directory (US-028 FR-2): a renewed check counts by the latest one.
      .flatMap((group) => latestMedical(group)?.id ?? []),
  );
  return records.flatMap((record) => {
    const person = shown.get(record.memberId);
    if (!person || record.replacedAt !== null) return [];
    if (record.kind === 'medical' && !medical.has(record.id)) return [];
    const found = expiryState(record.expiresOn, viewer.today);
    // A record that never expires is valid.
    const state: State = found === 'none' ? 'valid' : found;
    return [{ ...record, person, state, projects: [...(codes.get(person.id) ?? [])].sort() }];
  });
}
type Compliance = Awaited<ReturnType<typeof complianceRows>>[number];

const wantedStates = (input: ComplianceInput): readonly State[] => {
  const { view = 'attention' } = input.filters;
  if (view === 'all') return STATES;
  return view === 'attention' ? ['expired', 'expiring'] : [view];
};

async function buildCompliance(input: ComplianceInput) {
  const words = listWords(input);
  const { say, column, label } = words;
  const { language, viewer } = input;
  const rows = await complianceRows(input);
  const kinds = kindsOf(input);
  const counts = (group: readonly Compliance[]) =>
    STATES.map((state) => group.filter((row) => row.state === state).length);
  const stateColumns = STATES.map((state) => column(state, 'number', 1.3));

  /** `Safety passport · H2S`, as the profile shows it. A medical check is only "Medical". */
  const recordName = ({ kind, type, name }: Compliance) => {
    if (kind === 'medical') return label('recordKind', 'medical');
    if (kind === 'training' || !type) return name ?? label('recordKind', kind);
    if (type === 'other' && name) return name;
    const typed = label(kind === 'certificate' ? 'certificateType' : 'documentType', type);
    return name ? `${typed} · ${name}` : typed;
  };
  const wanted = wantedStates(input);
  const order: readonly State[] = ['expired', 'expiring', 'valid'];
  const register = rows
    .filter((row) => wanted.includes(row.state))
    .map((row) => ({ ...row, shownName: personName(row.person, language) }))
    .sort(
      (a, b) =>
        order.indexOf(a.state) - order.indexOf(b.state) ||
        (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999') ||
        words.byName(a.shownName, b.shownName),
    );
  const certificates = rows.filter(({ kind }) => kind === 'certificate');
  const view = input.filters.view ?? 'attention';
  const views = {
    attention: 'viewAttention',
    expired: 'expired',
    expiring: 'expiring',
    all: 'viewAll',
  } as const;

  const blocks: ReportBlock[] = [
    words.note('asOf', { at: words.time(input.clock()) }),
    {
      kind: 'figures',
      items: STATES.map((state) =>
        words.figure(state, rows.filter((row) => row.state === state).length),
      ),
    },
    ...(seesPersonal(input)
      ? []
      : [{ kind: 'text', tone: 'note', text: say('documentsLeftOut') } satisfies ReportBlock]),
    {
      kind: 'table',
      title: say('byRecordKind'),
      columns: [column('recordType', 'text', 3), ...stateColumns],
      rows: kinds.map((kind) => [
        label('recordKind', kind),
        ...counts(rows.filter((row) => row.kind === kind)),
      ]),
      empty: say('noRecords'),
    },
    ...(kinds.includes('certificate')
      ? [
          {
            kind: 'table',
            title: say('byCertificate'),
            columns: [column('type', 'text', 3), ...stateColumns],
            rows: CERTIFICATE_TYPES.flatMap((type) => {
              const group = certificates.filter((row) => row.type === type);
              return group.length > 0 ? [[label('certificateType', type), ...counts(group)]] : [];
            }),
            empty: say('noRecords'),
          } satisfies ReportBlock,
        ]
      : []),
    {
      kind: 'table',
      title: say('register'),
      columns: [
        column('name', 'text', 2),
        column('employeeId', 'reference', 1.2),
        column('employer', 'text', 1.7),
        column('projects', 'text', 1.5),
        column('recordType', 'text', 2.2),
        column('expiry', 'date', 1.3),
        column('state', 'status', 1.3),
      ],
      rows: register.map((row) => [
        row.shownName,
        row.person.employeeId,
        row.person.employer,
        reportList(row.projects, language) || null,
        recordName(row),
        row.expiresOn,
        row.expiresOn === null ? say('noExpiry') : say(row.state),
      ]),
      ...(viewer.company.has('workforce.view')
        ? { links: register.map((row) => `/workforce/${row.memberId}`) }
        : {}),
      empty: say('noRecords'),
    },
  ];
  return words.document(
    'workforceCompliance',
    [words.filter('view', say(views[view])), words.filterOf('recordType', 'recordKind', input.filters.kind)],
    blocks,
    false,
  );
}

/** US-114: for the whole company, or for the people assigned to chosen projects now. */
export const workforceComplianceReport: ListReport<ComplianceInput['filters']> = {
  key: 'workforce.compliance',
  scope: 'both',
  permission: 'projects.workforce.view',
  companyPermission: 'workforce.view',
  period: false,
  formats: ['pdf', 'xlsx'],
  filters: REPORT_FILTERS['workforce.compliance'],
  needs: (input) =>
    kindsOf(input).some((kind) => kind === 'medical' || kind === 'document') ? [PERSONAL] : [],
  count: async (input) => {
    const wanted = wantedStates(input);
    return (await complianceRows(input)).filter((row) => wanted.includes(row.state)).length;
  },
  build: buildCompliance,
};
