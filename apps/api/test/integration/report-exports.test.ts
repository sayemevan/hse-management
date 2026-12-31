import type {
  InspectionCategoryDto,
  ListExportKey,
  PermitTemplateOptionDto,
  ReportListDto,
  ReportRunDto,
  SafetySettingsDto,
  TemplateDetailDto,
} from '@hse/shared';
import { LIST_EXPORT_KEYS } from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { reportHelpers } from '../support/reports';
import { rowHelpers } from '../support/rows';
import { day, must, type Person, refused, type Team, teamHelpers, today } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';
import { readXlsx, type SheetRead } from '../support/xlsx';

let harness: IntegrationEnv;
const { team, crew, createProject, makeReadOnly, sql } = teamHelpers(() => harness);
const { ask, build: make, run } = reportHelpers(() => harness);

const HOUR = 3_600_000;
const uuid = () => crypto.randomUUID();
const insert = rowHelpers(() => harness);

let number = 0;
interface World {
  t: Team;
  eventType: string;
  permitTemplate: { id: string; version: string };
  inspectionTemplate: { id: string; version: string };
  equipmentCategory: string;
}
let world: World;

const on = (w: World, projectId = w.t.projectId) => {
  number += 1;
  return {
    company_id: w.t.target.id,
    project_id: projectId,
    number,
    created_at: Date.now(),
    updated_at: Date.now(),
    created_by: w.t.officer.id,
  };
};
const actionRow = (w: World, values: Record<string, unknown>, projectId?: string) =>
  insert('action', {
    ...on(w, projectId),
    source_module: 'manual',
    source_label: 'Manual',
    type: 'corrective',
    priority: 'medium',
    status: 'open',
    title: 'Fix the guard rail',
    owner_id: w.t.officer.id,
    due_on: day(20),
    ...values,
  });
const eventRow = (w: World, values: Record<string, unknown>, projectId?: string) =>
  insert('safety_event', {
    ...on(w, projectId),
    type_id: w.eventType,
    family: 'hazard',
    title: 'Loose board',
    occurred_at: Date.now() - HOUR,
    reported_by: w.t.worker.id,
    reported_severity: 'low',
    status: 'reported',
    received_at: Date.now(),
    ...values,
  });
const permitRow = (w: World, values: Record<string, unknown>, projectId?: string) =>
  insert('permit', {
    ...on(w, projectId),
    template_id: w.permitTemplate.id,
    template_version_id: w.permitTemplate.version,
    category: 'hot_work',
    status: 'active',
    description: 'Welding',
    starts_at: Date.now() - HOUR,
    ends_at: Date.now() + HOUR,
    activated_at: Date.now() - HOUR,
    requester_id: w.t.supervisor.id,
    field_values: '{}',
    ...values,
  });
const inspectionRow = (w: World, values: Record<string, unknown>, projectId?: string) =>
  insert('inspection', {
    ...on(w, projectId),
    template_id: w.inspectionTemplate.id,
    template_version_id: w.inspectionTemplate.version,
    status: 'draft',
    inspector_id: w.t.inspector.id,
    planned_on: today(),
    ...values,
  });
const assessmentRow = (w: World, values: Record<string, unknown>) =>
  insert('risk_assessment', {
    ...on(w),
    series_id: uuid(),
    revision: 0,
    kind: 'jsa',
    title: 'Lifting beams',
    scope: 'Lifting',
    owner_id: w.t.officer.id,
    status: 'approved',
    matrix_version: 1,
    ...values,
  });
const equipmentRow = async (w: World, name: string) => {
  const code = `EQ-${name}`;
  const id = await insert('equipment', {
    company_id: w.t.target.id,
    code,
    code_key: code.toLowerCase(),
    name,
    search_key: name,
    category_id: w.equipmentCategory,
    ownership: 'owned',
  });
  await insert('equipment_assignment', {
    company_id: w.t.target.id,
    equipment_id: id,
    project_id: w.t.projectId,
    from_on: day(-5),
  });
  return id;
};

/** Records of every module on both sides of each condition. */
async function build(): Promise<World> {
  const t = await team();
  const settings = must(
    await t.admin.client.call<SafetySettingsDto>('GET', '/safety-event-settings'),
  );
  const permits = must(
    await t.officer.client.call<PermitTemplateOptionDto[]>(
      'GET',
      `/projects/${t.projectId}/permit-templates`,
    ),
  );
  const [category] = must(
    await t.admin.client.call<InspectionCategoryDto[]>('GET', '/inspection-categories'),
  );
  const template = must(
    await t.admin.client.call<TemplateDetailDto>('POST', '/inspection-templates', {
      body: {
        nameEn: 'Daily check',
        nameAr: 'فحص يومي',
        categoryId: category?.id,
      },
    }),
    201,
  );
  const idOf = async (query: string, ...values: unknown[]) =>
    (
      await harness.env.DB.prepare(query)
        .bind(...values)
        .first<{ id: string }>()
    )?.id ?? '';
  const hotWork = permits.find((option) => option.name.en === 'Hot Work')?.id ?? '';
  must(await t.admin.client.call('GET', `/projects/${t.projectId}/equipment/options`));
  const w: World = {
    t,
    eventType: settings.types[0]?.id ?? '',
    permitTemplate: {
      id: hotWork,
      version: await idOf('SELECT id FROM permit_template_version WHERE template_id = ?', hotWork),
    },
    inspectionTemplate: {
      id: template.id,
      version: await idOf(
        'SELECT id FROM inspection_template_version WHERE template_id = ?',
        template.id,
      ),
    },
    equipmentCategory: await idOf(
      'SELECT id FROM equipment_category WHERE company_id = ?',
      t.target.id,
    ),
  };

  // Actions: 2 overdue, 4 open; one finished, one voided and one of another owner's.
  await actionRow(w, { due_on: day(-3) });
  await actionRow(w, {
    due_on: day(-1),
    status: 'in_progress',
    owner_id: t.worker.id,
  });
  await actionRow(w, { due_on: today() });
  await actionRow(w, { due_on: day(6) });
  await actionRow(w, {
    due_on: day(-9),
    status: 'closed',
    closed_at: Date.now(),
  });
  await actionRow(w, { due_on: day(-9), voided_at: Date.now() });
  await actionRow(w, {
    due_on: day(-9),
    status: 'completed',
    owner_id: t.supervisor.id,
  });

  // Events: 2 critical or high; 2 open hazards, 2 open incidents; one investigation overdue.
  await eventRow(w, { reported_severity: 'critical' });
  await eventRow(w, { reported_severity: 'low' });
  const incident = await eventRow(w, {
    family: 'incident',
    severity: 'high',
    status: 'under_investigation',
  });
  await insert('safety_event_investigation', {
    company_id: t.target.id,
    event_id: incident,
    lead_id: t.officer.id,
    due_on: day(-2),
  });
  await eventRow(w, { family: 'incident', status: 'verification' });
  await eventRow(w, {
    family: 'incident',
    reported_severity: 'critical',
    status: 'closed',
  });
  await eventRow(w, { reported_severity: 'critical', voided_at: Date.now() });

  // Permits: 1 in force, 1 suspended, 1 pending, 2 expired but not closed, 1 rejected, 1 draft.
  await permitRow(w, {});
  await permitRow(w, { suspended: 1 });
  await permitRow(w, { status: 'pending', activated_at: null, round: 1 });
  await permitRow(w, { ends_at: Date.now() - 1 });
  await permitRow(w, { status: 'expired', ends_at: Date.now() - HOUR });
  await permitRow(w, {
    status: 'expired',
    activated_at: null,
    ends_at: Date.now() - HOUR,
  });
  await permitRow(w, {
    status: 'pending',
    activated_at: null,
    rejected_at: Date.now(),
  });
  await permitRow(w, { status: 'draft', activated_at: null });

  // Inspections: 1 overdue, 1 today, 1 to review.
  await inspectionRow(w, { planned_on: day(-1) });
  await inspectionRow(w, {});
  await inspectionRow(w, {
    status: 'submitted',
    submitted_at: Date.now(),
    planned_on: day(-4),
  });
  await inspectionRow(w, { planned_on: day(-1), cancelled_at: Date.now() });
  await inspectionRow(w, { planned_on: day(5) });

  // Risk assessments: 1 past its review.
  await assessmentRow(w, { review_due_on: day(-1) });
  await assessmentRow(w, { review_due_on: today() });
  await assessmentRow(w, { review_due_on: day(-1), retired_at: Date.now() });
  await assessmentRow(w, {
    status: 'submitted',
    submitted_by: t.officer.id,
    submitted_at: Date.now(),
  });

  // Equipment: 1 out of use, 1 with a check overdue.
  const held = await equipmentRow(w, 'Crane');
  await insert('equipment_hold', {
    company_id: t.target.id,
    equipment_id: held,
    kind: 'reported_unsafe',
  });
  const late = await equipmentRow(w, 'Hoist');
  await insert('equipment_schedule', {
    company_id: t.target.id,
    equipment_id: late,
    interval_unit: 'day',
    interval_count: 1,
    next_due_on: day(-1),
  });
  await insert('equipment_certificate', {
    company_id: t.target.id,
    equipment_id: late,
    type: 'insurance',
    expires_on: day(2),
  });

  // People: both need attention (no medical check); one has a certificate that expires.
  const [first] = await crew(t, ['Karim Adel', 'Omar Said']);
  await insert('workforce_record', {
    company_id: t.target.id,
    workforce_member_id: first?.id,
    kind: 'certificate',
    name: 'Rigger',
    expires_on: day(3),
  });
  await insert('workforce_record', {
    company_id: t.target.id,
    workforce_member_id: first?.id,
    kind: 'medical',
    type: 'fit',
    issued_on: day(-300),
    expires_on: day(4),
  });
  return w;
}

// ---- Asking ------------------------------------------------------------------------------------

type Query = Record<string, string>;

/** Asks for the file, builds it and reads what the person downloads. */
async function exported(
  who: Person,
  reportKey: ListExportKey,
  filters: Query = {},
  more: Record<string, unknown> = {},
): Promise<{ run: ReportRunDto; about: SheetRead; table: SheetRead }> {
  const asked = must(
    await ask(who, {
      reportKey,
      format: 'xlsx',
      filters,
      ...(COMPANY.has(reportKey) ? {} : { projectIds: [world.t.projectId] }),
      ...more,
    }),
    202,
  );
  expect(await make(asked.id)).toEqual({ kind: 'done' });
  const done = await run(who, asked.id);
  expect(done, reportKey).toMatchObject({ state: 'ready', format: 'xlsx' });
  expect(done.fileName).toMatch(/\.xlsx$/);
  const file = await who.client.raw('GET', `/report-runs/${asked.id}/content`);
  expect(file.status).toBe(200);
  expect(file.headers.get('content-type')).toContain('spreadsheetml.sheet');
  const [about, table] = readXlsx(new Uint8Array(await file.arrayBuffer()));
  if (!about || !table) throw new Error('Two sheets were expected');
  return { run: done, about, table };
}
const COMPANY = new Set<ListExportKey>(['workforce.list', 'equipment.register', 'projects.list']);

interface Item {
  reference?: string | null;
  code?: string;
  fullName?: string;
}
/** Every row the screen shows, page after page. */
async function shown(who: Person, path: string, filters: Query): Promise<string[]> {
  const items: Item[] = [];
  for (let next: Query | null = {}; next;) {
    const query = new URLSearchParams({ ...filters, ...next }).toString();
    const answer: Item[] | { items: Item[]; total?: number; nextCursor?: number | null } = must(
      await who.client.call('GET', `${path}?${query}`),
    );
    const page: { items: Item[]; total?: number; nextCursor?: number | null } = Array.isArray(
      answer,
    )
      ? { items: answer }
      : answer;
    items.push(...page.items);
    next = page.nextCursor ? { cursor: String(page.nextCursor) } : null;
    if (page.total !== undefined) expect(page.items).toHaveLength(page.total);
  }
  return items.map((item) => item.reference ?? item.code ?? item.fullName ?? '');
}
const firstColumn = (table: SheetRead) => table.rows.slice(1).map((row) => String(row.A ?? ''));
const words = (sheet: SheetRead) =>
  sheet.rows.map((row) => Object.values(row).join(' | ')).join('\n');

/** The address of each list, and filters to try on it. */
const LISTS: Record<ListExportKey, (w: World) => [path: string, filters: object[]]> = {
  'actions.list': (w) => [
    `/projects/${w.t.projectId}/actions`,
    [
      { due: 'overdue' },
      { status: 'closed' },
      { voided: 'true' },
      { priority: 'medium' },
      { owner: w.t.worker.id },
      { search: 'guard' },
      { source: 'manual' },
    ],
  ],
  'inspections.list': (w) => [
    `/projects/${w.t.projectId}/inspections`,
    [{ status: 'submitted' }, { inspector: w.t.inspector.id }, { search: 'daily' }],
  ],
  'permits.list': (w) => [
    `/projects/${w.t.projectId}/permits`,
    [{ filter: 'pending' }, { filter: 'expired_open' }, { search: 'weld' }],
  ],
  'safety_events.list': (w) => [
    `/projects/${w.t.projectId}/safety-events`,
    [
      { filter: 'open' },
      { filter: 'critical_high' },
      { severity: 'critical' },
      { search: 'loose' },
    ],
  ],
  'risk_assessments.list': (w) => [
    `/projects/${w.t.projectId}/risk-assessments`,
    [{ filter: 'approved' }, { filter: 'review_overdue' }, { search: 'lifting' }],
  ],
  'toolbox_talks.list': (w) => [`/projects/${w.t.projectId}/toolbox-talks`, [{ search: 'heat' }]],
  'waste.register': (w) => [
    `/projects/${w.t.projectId}/waste-records`,
    [{ hazardous: 'true' }, { voided: 'true' }, { from: day(-3), to: day(-1) }],
  ],
  'drills.register': (w) => [
    `/projects/${w.t.projectId}/emergency/drills`,
    [{ status: 'planned' }, { type: 'fire' }, { cancelled: 'true' }],
  ],
  'equipment.list': (w) => [`/projects/${w.t.projectId}/equipment`, [{ search: 'crane' }]],
  'equipment.register': () => ['/equipment', [{ search: 'hoist' }]],
  'workforce.list': (w) => [
    '/workforce',
    [{ attention: 'true' }, { project: w.t.projectId }, { search: 'karim' }, { nationality: 'EG' }],
  ],
  'projects.list': () => ['/projects', [{ status: 'active' }]],
};

beforeAll(async () => {
  harness = await startIntegrationEnv();
  world = await build();
  const { t } = world;
  const base = {
    status: 'draft',
    topic_points: '[]',
    covered_points: '[]',
    additional_topics: '[]',
    questions: '[]',
    addenda: '[]',
  };
  for (const offset of [0, -1])
    await insert('toolbox_talk', {
      ...on(world),
      ...base,
      topic_title: JSON.stringify({
        en: '=Heat stress',
        ar: 'الإجهاد الحراري',
      }),
      conductor_id: t.supervisor.id,
      starts_at: Date.now() + offset * 24 * HOUR,
      talk_date: day(offset),
    });
  const type = await insert('waste_type', {
    company_id: t.target.id,
    name_en: 'Used oil',
    name_ar: 'زيت مستعمل',
    hazardous: 1,
    unit: 'l',
    status: 'active',
  });
  for (const [offset, more] of [
    [0, {}],
    [-2, { hazardous: 0 }],
    [-2, { voided_at: Date.now() }],
  ] as const)
    await insert('waste_record', {
      ...on(world),
      type_id: type,
      type_name_en: 'Used oil',
      type_name_ar: 'زيت مستعمل',
      hazardous: 1,
      quantity: 12.5,
      unit: 'l',
      treatment: 'recycled',
      collected_on: day(offset),
      ...more,
    });
  for (const more of [
    { status: 'planned' },
    { status: 'planned', type: 'evacuation' },
    { status: 'cancelled' },
  ])
    await insert('emergency_drill', {
      ...on(world),
      type: 'fire',
      title: 'Night drill',
      assembly_points: '[]',
      observer_ids: '[]',
      coordinator_id: t.officer.id,
      planned_at: Date.now() + HOUR,
      ...more,
    });
});
// The rows were written without their search text.
beforeAll(async () => {
  for (const [table, text] of [
    ['action', 'title'],
    ['inspection', "'daily check'"],
    ['permit', 'description'],
    ['safety_event', 'title'],
    ['risk_assessment', 'title'],
    ['toolbox_talk', "'heat stress'"],
    ['equipment', 'name'],
  ] as const)
    await sql(`UPDATE ${table} SET search_key = lower(${text})`);
});
afterAll(async () => {
  await harness.dispose();
});

describe('US-070 the lists as Excel files', () => {
  it('has every list of the specification', () => {
    expect(Object.keys(LISTS).sort()).toEqual([...LIST_EXPORT_KEYS].sort());
  });

  it.each(LIST_EXPORT_KEYS)('%s has the rows of the screen, in its order', async (key) => {
    const [path, tries] = LISTS[key](world);
    const { admin } = world.t;
    for (const filters of [{}, ...tries] as Query[]) {
      const rows = await shown(admin, path, filters);
      const name = `${key} ${JSON.stringify(filters)}`;
      expect(rows.length, `${name} needs rows`).toBeGreaterThan(0);
      const file = await exported(admin, key, filters);
      expect(firstColumn(file.table), name).toEqual(rows);
      expect(file.run.rows, name).toBe(rows.length);
    }
  });

  it('gives each person only what their own list shows', async () => {
    const { t } = world;
    const pm = await exported(t.pm, 'inspections.list');
    expect(firstColumn(pm.table)).toEqual(
      await shown(t.pm, `/projects/${t.projectId}/inspections`, {}),
    );
    const projects = await exported(t.pm, 'projects.list');
    expect(firstColumn(projects.table)).toEqual([t.projectCode]);
  });

  it('is written in the language of the person', async () => {
    const {
      table,
      about,
      run: made,
    } = await exported(
      world.t.officer,
      'toolbox_talks.list',
      {},
      {
        language: 'ar',
      },
    );
    expect(table.xml).toContain('rightToLeft="1"');
    expect(words(table)).toContain('الإجهاد الحراري');
    expect(about.xml).toContain('rightToLeft="1"');
    expect(made.fileName).toContain('.xlsx');
  });

  it('keeps a title that looks like a formula as it was typed', async () => {
    const { table } = await exported(world.t.officer, 'toolbox_talks.list');
    expect(words(table)).toContain('=Heat stress');
    expect(table.xml).not.toContain('<f>');
  });

  it('never holds what the workforce export leaves out', async () => {
    const { t } = world;
    const member = await harness.env.DB.prepare(
      "SELECT id FROM workforce_member WHERE company_id = ? AND full_name = 'Karim Adel'",
    )
      .bind(t.target.id)
      .first<{ id: string }>();
    await insert('workforce_emergency_contact', {
      company_id: t.target.id,
      workforce_member_id: member?.id,
      name: 'Mona Adel',
      relationship: 'spouse',
      phone: '+966500000001',
    });
    const { table, about } = await exported(t.admin, 'workforce.list', {
      nationality: 'EG',
    });
    expect(Object.values(table.rows[0] ?? {})).toHaveLength(7);
    const all = `${words(table)}\n${words(about)}`;
    expect(all).toContain('Karim Adel');
    expect(all).not.toMatch(/500000001|Mona Adel/);
    expect(all).not.toMatch(/\bEG\b|Egypt/);
  });

  it("doesn't name a person of another company", async () => {
    const other = await team();
    await sql("UPDATE user SET full_name = 'Secret Stranger' WHERE id = ?", other.officer.id);
    const { about, table } = await exported(world.t.officer, 'actions.list', {
      owner: other.officer.id,
    });
    expect(words(about)).not.toContain('Secret Stranger');
    expect(table.rows).toHaveLength(1);
  });
});

describe('US-070 who may export, and how much', () => {
  const ask1 = (who: Person, reportKey: string, more: Record<string, unknown> = {}) =>
    ask(who, {
      reportKey,
      format: 'xlsx',
      projectIds: [world.t.projectId],
      ...more,
    });

  it('offers the exports beside the reports, not as reports', async () => {
    const list = async (who: Person) =>
      must(await who.client.call<ReportListDto>('GET', '/reports'));
    const officer = await list(world.t.officer);
    expect(officer.exports).toEqual(expect.arrayContaining(['actions.list', 'projects.list']));
    expect(officer.exports).not.toContain('workforce.list');
    expect(officer.reports.some(({ key }) => officer.exports.includes(key))).toBe(false);
    expect((await list(world.t.worker)).exports).toEqual([]);
    expect([...(await list(world.t.admin)).exports].sort()).toEqual([...LIST_EXPORT_KEYS].sort());
    refused(
      await world.t.admin.client.call('GET', '/reports/actions.list/preview?language=en'),
      404,
    );
  });

  it('refuses others, PDFs, several projects and unknown filters', async () => {
    const { t } = world;
    for (const key of LIST_EXPORT_KEYS)
      refused(await ask1(t.worker, key, COMPANY.has(key) ? { projectIds: undefined } : {}), 403);
    refused(await ask1(t.officer, 'workforce.list', { projectIds: undefined }), 403);
    refused(await ask1(t.officer, 'actions.list', { format: 'pdf' }), 422);
    refused(await ask1(t.officer, 'actions.list', { filters: { colour: 'red' } }), 422);
    refused(await ask1(t.officer, 'actions.list', { filters: { cursor: '20' } }), 422);
    const second = await createProject(t.admin.client);
    refused(
      await ask1(t.admin, 'actions.list', {
        projectIds: [t.projectId, second.id],
      }),
      422,
    );
    refused(await ask1(t.admin, 'actions.list', { projectIds: undefined }), 422);
  });

  it('checks the permission again when the file is built', async () => {
    const { t } = world;
    const asked = must(await ask1(t.officer, 'actions.list'), 202);
    await sql(
      "DELETE FROM role_permission WHERE role_code = 'safety_officer' AND permission_code = 'projects.reports.create'",
    );
    await make(asked.id);
    expect(await run(t.officer, asked.id)).toMatchObject({
      state: 'failed',
      failure: 'access_changed',
    });
    await sql(
      "INSERT INTO role_permission (role_code, permission_code) VALUES ('safety_officer', 'projects.reports.create')",
    );
  });

  it('exports 20,000 rows and refuses one more', async () => {
    const { t } = world;
    const own = await createProject(t.admin.client);
    const sample = await actionRow(world, { due_on: day(3) }, own.id);
    const { results } = await harness.env.DB.prepare('PRAGMA table_info(action)').all<{
      name: string;
    }>();
    const columns = results.map(({ name }) => name);
    const from = columns
      .map((name) =>
        name === 'id'
          ? 'lower(hex(randomblob(16)))'
          : name === 'number'
            ? '100000 + n'
            : `a.${name}`,
      )
      .join(', ');
    const copy = (first: number, last: number) =>
      sql(
        `INSERT INTO action (${columns.join(', ')}) WITH RECURSIVE c(n) AS (SELECT ${String(first)} UNION ALL SELECT n + 1 FROM c WHERE n < ${String(last)}) SELECT ${from} FROM c JOIN action a ON a.id = ?`,
        sample,
      );
    for (let first = 1; first < 19_999; first += 5_000)
      await copy(first, Math.min(first + 4_999, 19_999));
    const { table, run: made } = await exported(
      t.admin,
      'actions.list',
      {},
      { projectIds: [own.id] },
    );
    expect(made.rows).toBe(20_000);
    expect(new Set(firstColumn(table)).size).toBe(20_000);
    await copy(20_000, 20_000);
    const over = await ask1(t.admin, 'actions.list', { projectIds: [own.id] });
    refused(over, 422, 'REPORT_TOO_LARGE');
    expect(over.body.error.params).toEqual({ count: 20_001, limit: 20_000 });
  });

  it('works in a company that may only read', async () => {
    await makeReadOnly(world.t.target);
    const { table } = await exported(world.t.officer, 'actions.list');
    expect(table.rows.length).toBeGreaterThan(1);
  });
});
