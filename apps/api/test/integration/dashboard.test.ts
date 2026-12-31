import {
  type CompanyDashboardDto,
  COMPANY_ROLES,
  DASHBOARD_FIGURES,
  type DashboardFigure,
  type DashboardTileDto,
  figureHref,
  type MyDashboardDto,
  OVERVIEW_FIGURES,
  type PermitTemplateOptionDto,
  type ProjectDashboardDto,
  PROJECT_ROLES,
  type SafetySettingsDto,
  type InspectionCategoryDto,
  type TemplateDetailDto,
  zonedDayStart,
  zonedIsoDate,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '../../src/database/client';
import { accessOverview, PermissionResolver, type RoleCode } from '../../src/modules/identity';
import { dashboardSourceOf, dashboardSources, monthRange, registerDashboardSource } from '../../src/platform/dashboard';
import { rowHelpers } from '../support/rows';
import { day, must, type Person, refused, type Team, teamHelpers, today } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, crew, createProject, giveProjectRole, makeReadOnly, signedIn, sql } = teamHelpers(
  () => harness,
);

const HOUR = 3_600_000;
const ZONE = 'Asia/Riyadh';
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

beforeAll(async () => {
  harness = await startIntegrationEnv();
  world = await build();
});
afterAll(async () => {
  await harness.dispose();
});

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
      body: { nameEn: 'Daily check', nameAr: 'فحص يومي', categoryId: category?.id },
    }),
    201,
  );
  const idOf = async (query: string, ...values: unknown[]) =>
    (await harness.env.DB.prepare(query).bind(...values).first<{ id: string }>())?.id ?? '';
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
    equipmentCategory: await idOf('SELECT id FROM equipment_category WHERE company_id = ?', t.target.id),
  };

  // Actions: 2 overdue, 4 open; one finished, one voided and one of another owner's.
  await actionRow(w, { due_on: day(-3) });
  await actionRow(w, { due_on: day(-1), status: 'in_progress', owner_id: t.worker.id });
  await actionRow(w, { due_on: today() });
  await actionRow(w, { due_on: day(6) });
  await actionRow(w, { due_on: day(-9), status: 'closed', closed_at: Date.now() });
  await actionRow(w, { due_on: day(-9), voided_at: Date.now() });
  await actionRow(w, { due_on: day(-9), status: 'completed', owner_id: t.supervisor.id });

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
  await eventRow(w, { family: 'incident', reported_severity: 'critical', status: 'closed' });
  await eventRow(w, { reported_severity: 'critical', voided_at: Date.now() });

  // Permits: 1 in force, 1 suspended, 1 pending, 2 expired but not closed, 1 rejected, 1 draft.
  await permitRow(w, {});
  await permitRow(w, { suspended: 1 });
  await permitRow(w, { status: 'pending', activated_at: null, round: 1 });
  await permitRow(w, { ends_at: Date.now() - 1 });
  await permitRow(w, { status: 'expired', ends_at: Date.now() - HOUR });
  await permitRow(w, { status: 'expired', activated_at: null, ends_at: Date.now() - HOUR });
  await permitRow(w, { status: 'pending', activated_at: null, rejected_at: Date.now() });
  await permitRow(w, { status: 'draft', activated_at: null });

  // Inspections: 1 overdue, 1 today, 1 to review.
  await inspectionRow(w, { planned_on: day(-1) });
  await inspectionRow(w, {});
  await inspectionRow(w, { status: 'submitted', submitted_at: Date.now(), planned_on: day(-4) });
  await inspectionRow(w, { planned_on: day(-1), cancelled_at: Date.now() });
  await inspectionRow(w, { planned_on: day(5) });

  // Risk assessments: 1 past its review.
  await assessmentRow(w, { review_due_on: day(-1) });
  await assessmentRow(w, { review_due_on: today() });
  await assessmentRow(w, { review_due_on: day(-1), retired_at: Date.now() });
  await assessmentRow(w, { status: 'submitted', submitted_by: t.officer.id, submitted_at: Date.now() });

  // Equipment: 1 out of use, 1 with a check overdue.
  const held = await equipmentRow(w, 'Crane');
  await insert('equipment_hold', { company_id: t.target.id, equipment_id: held, kind: 'reported_unsafe' });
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

const dashboard = async (who: Person, projectId = world.t.projectId) =>
  must(await who.client.call<ProjectDashboardDto>('GET', `/projects/${projectId}/dashboard`));
const mine = async (who: Person) => must(await who.client.call<MyDashboardDto>('GET', '/dashboard/me'));
const company = async (who: Person, query = '') =>
  must(await who.client.call<CompanyDashboardDto>('GET', `/dashboard/company${query}`));
const values = (tiles: DashboardTileDto[]) =>
  Object.fromEntries(tiles.map((tile) => [tile.figure, tile.value]));
/** How many records the list behind an address has. */
async function listed(who: Person, href: string): Promise<number> {
  const page = must(
    await who.client.call<{ total?: number; items: unknown[]; nextCursor?: number | null }>('GET', href),
  );
  if (page.total !== undefined) return page.total;
  expect(page.nextCursor ?? null).toBeNull();
  return page.items.length;
}

async function asRole(role: RoleCode): Promise<Person> {
  const { account, client } = await signedIn(world.t.target, role);
  if ((PROJECT_ROLES as readonly string[]).includes(role))
    await giveProjectRole(account.id, world.t.target, world.t.projectId, role);
  return { id: account.id, client };
}

describe('US-065, PLT-46 project dashboard', () => {
  it('shows the figures of every module', async () => {
    const result = await dashboard(world.t.admin);
    expect(result.unavailable).toEqual([]);
    expect(values(result.attention)).toEqual({
      critical_events: 2,
      expired_permits: 2,
      overdue_investigations: 1,
      overdue_actions: 2,
      overdue_inspections: 1,
      unavailable_equipment: 1,
      overdue_equipment: 1,
      overdue_risk_assessments: 1,
      workforce_attention: 2,
    });
    expect(values(result.now)).toEqual({
      permits_in_force: 1,
      permits_pending: 1,
      open_hazards: 2,
      open_incidents: 2,
      inspections_today: 1,
      open_actions: 4,
      inspections_to_review: 1,
    });
    expect(result.charts.actionsByMonth?.series).toEqual([
      { key: 'raised', values: [0, 0, 0, 0, 0, 6] },
      { key: 'closed', values: [0, 0, 0, 0, 0, 1] },
    ]);
    expect(result.activity?.length).toBeGreaterThan(0);
    expect(result.activity?.length).toBeLessThanOrEqual(5);
  });

  it.each(COMPANY_ROLES)('every tile equals the list it opens: %s', async (role) => {
    const who = await asRole(role);
    const result = await dashboard(who);
    expect(result.unavailable).toEqual([]);
    const tiles = [...result.attention, ...result.now];
    for (const tile of tiles)
      expect(await listed(who, tile.href), `${tile.figure} ${tile.href}`).toBe(tile.value);
    // A figure is shown exactly to those who may open its list (US-065 FR-1).
    const granted = new Set(
      must(
        await who.client.call<{ myPermissions: string[] }>('GET', `/projects/${world.t.projectId}`),
      ).myPermissions,
    );
    for (const figure of ['open_hazards', 'permits_in_force', 'open_actions', 'inspections_today'] as const) {
      const permission = dashboardSourceOf(DASHBOARD_FIGURES[figure].module)?.permission ?? '';
      expect(figure in values(result.now), `${role} ${figure}`).toBe(granted.has(permission));
    }
  });

  it('gives people who only see their own reports no event numbers', async () => {
    const { attention, now, charts } = await dashboard(world.t.worker);
    const shown = Object.keys({ ...values(attention), ...values(now) }) as DashboardFigure[];
    expect(shown.filter((figure) => DASHBOARD_FIGURES[figure].module === 'safety_events')).toEqual([]);
    expect(charts.eventsByMonth).toBeNull();
  });

  it('lists the next seven days, today included, and names records only for those who may open them', async () => {
    const { t } = world;
    const own = await createProject(t.admin.client);
    const lines = async (who: Person) => (await dashboard(who, own.id)).upcoming;
    await actionRow(world, { due_on: day(-1), title: 'Yesterday' }, own.id);
    await actionRow(world, { due_on: today(), title: 'First' }, own.id);
    await actionRow(world, { due_on: day(6), title: 'Last' }, own.id);
    await actionRow(world, { due_on: day(7), title: 'After' }, own.id);
    expect((await lines(t.admin)).map((line) => line.title?.en)).toEqual(['First', 'Last']);

    const all = (await dashboard(t.admin)).upcoming;
    expect(all.map((line) => line.date)).toEqual([...all.map((line) => line.date)].sort());
    expect(new Set(all.map((line) => line.kind))).toEqual(
      new Set([
        'permit_ending',
        'inspection_planned',
        'action_due',
        'risk_assessment_review',
        'worker_record',
        'equipment_certificate',
      ]),
    );
    const records = all.filter((line) => line.kind === 'worker_record');
    expect(records.map((line) => [line.title?.en, line.record?.kind])).toEqual([
      ['Karim Adel', 'certificate'],
      ['Karim Adel', 'medical'],
    ]);
    const [certificate] = all.filter((line) => line.kind === 'equipment_certificate');
    expect(certificate).toMatchObject({
      reference: 'EQ-Hoist',
      title: { en: 'Hoist' },
      record: { kind: 'equipment', type: 'insurance', name: null },
      href: expect.stringMatching(/\/equipment\/[0-9a-f-]{36}$/) as string,
    });
    // A project manager sees the project's people but no profiles: no name, and no medical check.
    const manager = (await dashboard(t.pm)).upcoming.filter((line) => line.kind === 'worker_record');
    const me = must(await t.pm.client.call<{ permissions: string[] }>('GET', '/auth/me'));
    if (!me.permissions.includes('workforce.view'))
      expect(manager.map((line) => [line.title, line.record, line.href])).toEqual([
        [null, null, `/projects/${t.projectId}/workforce?attention=true`],
      ]);
  });

  it('hides a planned drill from those who do not see it in the drill list', async () => {
    const { t } = world;
    await insert('emergency_drill', {
      ...on(world),
      type: 'fire',
      title: 'Unannounced drill',
      status: 'planned',
      assembly_points: '[]',
      observer_ids: '[]',
      coordinator_id: t.officer.id,
      planned_at: Date.now() + HOUR,
    });
    const kinds = async (who: Person) => (await dashboard(who)).upcoming.map((line) => line.kind);
    expect(await kinds(t.officer)).toContain('drill_planned');
    expect(await kinds(t.worker)).not.toContain('drill_planned');
    expect(await kinds(t.client)).not.toContain('drill_planned');
  });

  it('has no dashboard for an archived project, and 404 without access', async () => {
    const { t } = world;
    const old = await createProject(t.admin.client);
    await actionRow(world, { due_on: day(-1) }, old.id);
    await sql("UPDATE project SET status = 'archived' WHERE id = ?", old.id);
    expect(await dashboard(t.admin, old.id)).toMatchObject({ archived: true, attention: [], now: [] });
    refused(await t.worker.client.call('GET', `/projects/${old.id}/dashboard`), 404);
    expect((await company(t.admin, '?status=all')).projects.map((row) => row.id)).not.toContain(old.id);
    refused(await t.admin.client.call('GET', '/dashboard/company?status=archived'), 422);
  });

  it('answers with the rest when one source fails, and names it', async () => {
    const real = dashboardSourceOf('permits');
    if (!real) throw new Error('no source');
    const parts = await dashboard(world.t.admin);
    for (const broken of [
      // A bad statement, and a source that throws while it writes one.
      (input: Parameters<NonNullable<typeof real.figures>>[0]) => {
        const part = real.figures?.(input);
        return part ? { ...part, statement: input.db.$client.prepare('SELECT nothing') as never } : null;
      },
      () => {
        throw new Error('broken');
      },
    ]) {
      registerDashboardSource({ ...real, figures: broken });
      try {
        const result = await dashboard(world.t.admin);
        expect(result.unavailable).toEqual(['permits']);
        expect(values(result.attention)).not.toHaveProperty('expired_permits');
        expect(values(result.attention).overdue_actions).toBe(values(parts.attention).overdue_actions);
        const overview = await company(world.t.admin);
        expect(overview.unavailable).toEqual(['permits']);
        expect(overview.totals.permits_in_force).toBeNull();
      } finally {
        registerDashboardSource(real);
      }
    }
  });

  it('reads the same from a batch as from single statements', async () => {
    const { t } = world;
    const db = createDatabase(harness.env.DB);
    const resolver = new PermissionResolver(db);
    const input = {
      db,
      viewer: { ...(await accessOverview(resolver, t.admin.id, t.target.id)), today: today() },
      projectIds: [t.projectId],
      now: Date.now(),
      today: today(),
      timeZone: ZONE,
    };
    let compared = 0;
    for (const source of dashboardSources()) {
      const parts = [
        source.figures?.(input) ?? null,
        ...(source.waiting?.(input) ?? []),
        ...(source.upcoming?.(input) ?? []),
        source.monthly?.(input, monthRange(today(), 3, ZONE)) ?? null,
      ].filter((part) => part !== null);
      for (const { statement } of parts) {
        const [batched] = await db.batch([statement as never]);
        expect(batched, source.module).toEqual(await statement.all());
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(20);
  });

  it('cuts months at midnight in the company time zone', async () => {
    const range = monthRange('2027-03-15', 12, ZONE);
    expect(range.months[0]).toBe('2026-04');
    expect(range.months.at(-1)).toBe('2027-03');
    // 1 March 00:00 in Riyadh is 28 February 21:00 UTC.
    expect(new Date(range.starts.at(-1) ?? 0).toISOString()).toBe('2027-02-28T21:00:00.000Z');
    // With daylight saving the months have different offsets.
    const london = monthRange('2027-04-10', 2, 'Europe/London');
    expect(london.starts.map((start) => new Date(start).toISOString())).toEqual([
      '2027-03-01T00:00:00.000Z',
      '2027-03-31T23:00:00.000Z',
    ]);

    const { t } = world;
    const own = await createProject(t.admin.client);
    const first = zonedDayStart(`${today().slice(0, 8)}01`, ZONE);
    await eventRow(world, { family: 'near_miss', occurred_at: first }, own.id);
    await eventRow(world, { family: 'near_miss', occurred_at: first - 1 }, own.id);
    await eventRow(world, { family: 'incident', occurred_at: first - 1 }, own.id);
    const { charts } = await dashboard(t.admin, own.id);
    const last = (key: string) =>
      charts.eventsByMonth?.series.find((series) => series.key === key)?.values.slice(-2);
    expect(charts.eventsByMonth?.months.at(-1)).toBe(today().slice(0, 7));
    expect(last('near_miss')).toEqual([1, 1]);
    expect(last('incident')).toEqual([1, 0]);
  });
});

describe('US-064 my day', () => {
  const kinds = (result: MyDashboardDto) => result.items.map((item) => item.kind);

  it('shows what waits for this person, most urgent first', async () => {
    const { t } = world;
    const result = await mine(t.officer);
    expect(result.unavailable).toEqual([]);
    expect(result.items.map((item) => [item.kind, item.daysOverdue])).toEqual([
      ['action_due', 3],
      ['investigation', 2],
      // The first step of Hot Work is the safety officer's.
      ['permit_sign', null],
      ['action_due', 0],
      ['event_review', null],
      ['event_review', null],
      ['inspection_review', null],
      ['action_verify', null],
    ]);
    expect(result.items[0]).toMatchObject({
      projectCode: t.projectCode,
      href: expect.stringContaining(`/projects/${t.projectId}/actions/`) as string,
    });
    expect(result.more).toEqual([]);
    // The project manager signs the second step, not the first.
    expect(kinds(await mine(t.pm))).not.toContain('permit_sign');
    expect(kinds(await mine(t.inspector)).filter((kind) => kind === 'inspection_due')).toHaveLength(2);
    const worker = await mine(t.worker);
    expect(worker.items.map((item) => [item.kind, item.daysOverdue])).toEqual([['action_due', 1]]);
    expect(kinds(await mine(t.client))).toEqual([]);
  });

  it('agrees with the personal lists', async () => {
    const { t } = world;
    for (const who of [t.officer, t.pm, t.manager, t.inspector]) {
      const { items } = await mine(who);
      const count = (kind: string) => items.filter((item) => item.kind === kind).length;
      const tab = async (path: string) =>
        must(await who.client.call<{ total: number }>('GET', path)).total;
      expect(count('permit_sign')).toBe(await tab('/me/permits?tab=to_approve'));
      expect(count('risk_assessment_approve')).toBe(await tab('/me/risk-assessments?tab=to_approve'));
      expect(count('inspection_review')).toBe(await tab('/me/inspections?tab=to_review'));
    }
  });

  it('drops an item when it is done, moves a permit to the next signer, and counts the rest', async () => {
    const { t } = world;
    const own = await createProject(t.admin.client);
    const { account, client } = await signedIn(t.target, 'project_manager');
    const pm: Person = { id: account.id, client };
    await giveProjectRole(pm.id, t.target, own.id, 'project_manager');
    const permit = await permitRow(world, { status: 'pending', activated_at: null, round: 1 }, own.id);
    expect(kinds(await mine(pm))).toEqual([]);
    await sql('UPDATE permit SET current_step = 1 WHERE id = ?', permit);
    expect(kinds(await mine(pm))).toEqual(['permit_sign']);
    // Whoever signed another step of the round can't sign this one.
    const approval = await insert('permit_approval', {
      company_id: t.target.id,
      permit_id: permit,
      step_index: 0,
      round: 1,
      decision: 'approved',
      conditions: '[]',
      decided_by: pm.id,
    });
    expect(kinds(await mine(pm))).toEqual([]);
    await sql('UPDATE permit_approval SET voided_at = 1 WHERE id = ?', approval);
    expect(kinds(await mine(pm))).toEqual(['permit_sign']);
    await sql('UPDATE permit SET person_in_charge_id = ? WHERE id = ?', pm.id, permit);
    expect(kinds(await mine(pm))).toEqual([]);

    const ids: string[] = [];
    for (let index = 0; index < 13; index += 1)
      ids.push(await actionRow(world, { owner_id: pm.id, due_on: day(-index) }, own.id));
    const busy = await mine(pm);
    expect(busy.items).toHaveLength(10);
    expect(busy.items[0]).toMatchObject({ daysOverdue: 12 });
    expect(busy.more).toEqual([
      { kind: 'action_due', total: 13, href: '/my-actions?due=overdue,due_today' },
    ]);
    for (const id of ids) await sql("UPDATE action SET status = 'completed' WHERE id = ?", id);
    expect((await mine(pm)).items).toEqual([]);
  });

  it('shows a talk to its conductor today only', async () => {
    const { t } = world;
    const talk = (values: Record<string, unknown>) =>
      insert('toolbox_talk', {
        ...on(world),
        status: 'draft',
        topic_title: JSON.stringify({ en: 'Heat stress', ar: 'الإجهاد الحراري' }),
        topic_points: '[]',
        covered_points: '[]',
        additional_topics: '[]',
        questions: '[]',
        addenda: '[]',
        conductor_id: t.supervisor.id,
        starts_at: Date.now(),
        talk_date: today(),
        ...values,
      });
    await talk({});
    await talk({ talk_date: day(1) });
    await talk({ status: 'completed' });
    const items = (await mine(t.supervisor)).items.filter((item) => item.kind === 'toolbox_talk');
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toEqual({ en: 'Heat stress', ar: 'الإجهاد الحراري' });
  });

  it('opens the lists of the only project, the overview, or the projects below', async () => {
    const { t } = world;
    const one = (await mine(t.inspector)).today;
    expect(one.projectCount).toBe(1);
    for (const tile of one.tiles) {
      expect(tile.href).toBe(figureHref(t.projectId, tile.figure));
      expect(await listed(t.inspector, tile.href)).toBe(tile.value);
    }
    const all = (await mine(t.admin)).today;
    const overview = await company(t.admin, '?status=all');
    expect(new Set(all.tiles.map((tile) => tile.href))).toEqual(new Set(['/overview?status=all']));
    for (const figure of ['permits_in_force', 'overdue_actions', 'critical_events'] as const)
      expect(values(all.tiles)[figure]).toBe(overview.totals[figure]);

    const second = await createProject(t.admin.client);
    const officer = await asRole('safety_officer');
    await giveProjectRole(officer.id, t.target, second.id, 'worker');
    const several = (await mine(officer)).today;
    expect(several.projects).toHaveLength(2);
    // A worker there: no event numbers, a dash and not a zero.
    expect(several.projects.find((row) => row.id === second.id)?.values.critical_events).toBeNull();
    expect(several.projects.find((row) => row.id === t.projectId)?.values.critical_events).toBe(2);
    expect(new Set(several.tiles.map((tile) => tile.href))).toEqual(new Set(['#my-projects']));
  });

  it('works without any project and in a read-only company', async () => {
    const { client } = await signedIn(world.t.target, 'worker');
    const empty = must(await client.call<MyDashboardDto>('GET', '/dashboard/me'));
    expect(empty).toMatchObject({ items: [], today: { projectCount: 0, tiles: [], projects: [] } });
    const other = await team();
    await makeReadOnly(other.target);
    expect((await mine(other.admin)).today.projectCount).toBe(1);
    expect((await company(other.admin)).projects).toHaveLength(1);
    // Another company's records never count.
    expect((await company(other.admin)).totals.overdue_actions).toBe(0);
  });
});

describe('US-064 projects overview', () => {
  it('adds up its rows, puts the most urgent first, and every number opens its list', async () => {
    const { t } = world;
    const result = await company(t.admin);
    expect(result.allProjects).toBe(true);
    for (const figure of OVERVIEW_FIGURES)
      expect(result.totals[figure], figure).toBe(
        result.projects.reduce((sum, row) => sum + (row.values[figure] ?? 0), 0),
      );
    expect(result.projects[0]?.id).toBe(t.projectId);
    for (const figure of OVERVIEW_FIGURES)
      expect(await listed(t.admin, figureHref(t.projectId, figure)), figure).toBe(
        result.projects[0]?.values[figure],
      );
    const byName = await company(t.admin, '?sort=name');
    const names = byName.projects.map((row) => row.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(result.charts.overdueActions?.[0]).toMatchObject({ projectId: t.projectId, value: 2 });
    expect(result.charts.eventsByMonth?.months).toHaveLength(12);
  });

  it('shows a project manager their projects, by status, and refuses others', async () => {
    const { t } = world;
    const { account, client } = await signedIn(t.target, 'project_manager');
    const pm: Person = { id: account.id, client };
    const [first, second] = [await createProject(t.admin.client), await createProject(t.admin.client)];
    await giveProjectRole(pm.id, t.target, first.id, 'project_manager');
    await giveProjectRole(pm.id, t.target, second.id, 'project_manager');
    const both = await company(pm);
    expect(both.allProjects).toBe(false);
    expect(both.projects.map((row) => row.id).sort()).toEqual([first.id, second.id].sort());
    await sql("UPDATE project SET status = 'completed' WHERE id = ?", second.id);
    expect((await company(pm)).projects.map((row) => row.id)).toEqual([first.id]);
    expect((await company(pm, '?status=completed')).projects.map((row) => row.id)).toEqual([second.id]);
    refused(await t.officer.client.call('GET', '/dashboard/company'), 403);
    refused(await t.worker.client.call('GET', '/dashboard/company'), 403);
  });

  it('reads more than 100 projects in one batch', async () => {
    const other = await team();
    const { account, client } = await signedIn(other.target, 'auditor');
    const now = Date.now();
    const rows = Array.from({ length: 120 }, (_, index) => ({ id: uuid(), code: `P${String(index)}` }));
    await harness.env.DB.batch(
      rows.flatMap(({ id, code }) => [
        harness.env.DB.prepare(
          `INSERT INTO project (id, company_id, code, name, client_name, country_code, start_date,
             status, status_changed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'Client', 'SA', '2026-12-01', 'active', ?, ?, ?)`,
        ).bind(id, other.target.id, code, code, now, now, now),
        harness.env.DB.prepare(
          `INSERT INTO user_role (id, user_id, role_code, scope_level, company_id, project_id, created_at, updated_at)
           VALUES (?, ?, 'auditor', 'project', ?, ?, 0, 0)`,
        ).bind(uuid(), account.id, other.target.id, id),
      ]),
    );
    const result = await company({ id: account.id, client });
    expect(result.unavailable).toEqual([]);
    expect(result.projects).toHaveLength(120);
    expect(result.totals.overdue_actions).toBe(0);
  });
});

it('uses the day of the company, not of the server', () => {
  // 21:30 UTC is already the next day in Riyadh.
  expect(zonedIsoDate(Date.UTC(2027, 1, 28, 21, 30), ZONE)).toBe('2027-03-01');
});
