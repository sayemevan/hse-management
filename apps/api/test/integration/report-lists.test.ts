import {
  addIsoDays,
  COMPANY_ROLES,
  type InspectionCategoryDto,
  LIST_REPORTS,
  type PermitTemplateOptionDto,
  PROJECT_ROLES,
  type ProjectDashboardDto,
  REPORT_FILTERS,
  type ReportDocument,
  type ReportListDto,
  type ReportPreviewDto,
  type ReportValue,
  type SafetySettingsDto,
  type TemplateDetailDto,
  zonedDayStart,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { reportDefinitions } from '../../src/platform/reporting';
import { reportHelpers, wordsOf } from '../support/reports';
import { rowHelpers } from '../support/rows';
import { day, must, type Person, refused, type Team, teamHelpers } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
let t: Team;
/** A second project: the officer has a role there, the project manager none. */
let second: { id: string; code: string };
let areaId: string;
let settings: SafetySettingsDto;
let inspectionTemplate: { id: string; version: string };
let permitTemplate: { id: string; version: string };
const [guard, plate] = [crypto.randomUUID(), crypto.randomUUID()];

const helpers = teamHelpers(() => harness);
const { team, crew, createProject, giveProjectRole, signedIn, sql } = helpers;
const { ask, build, pages, run } = reportHelpers(() => harness);
const insert = rowHelpers(() => harness);

const ZONE = 'Asia/Riyadh';
const HOUR = 3_600_000;
/** All records of these tests stand around February 2026; every clock is later than that. */
const FEBRUARY = { from: '2026-02-01', to: '2026-02-28' };
/** Hours after midnight of a day in Riyadh. */
const at = (isoDate: string, hours = 10) => zonedDayStart(isoDate, ZONE) + hours * HOUR;

let number = 0;
const on = (projectId = t.projectId, createdAt = at('2026-02-10')) => {
  number += 1;
  return {
    company_id: t.target.id,
    project_id: projectId,
    number,
    created_at: createdAt,
    updated_at: createdAt,
    created_by: t.officer.id,
  };
};

type Query = Record<string, string | undefined>;
const ask4 = (who: Person, key: string, query: Query = {}) => {
  const params = new URLSearchParams({ language: 'en' });
  const all: Query = { projects: t.projectId, ...FEBRUARY, ...query };
  for (const [name, value] of Object.entries(all)) if (value) params.set(name, value);
  return who.client.call<ReportPreviewDto>('GET', `/reports/${key}/preview?${params.toString()}`);
};
const preview = async (who: Person, key: string, query: Query = {}) =>
  must(await ask4(who, key, query)).document;

const figures = (document: ReportDocument) =>
  Object.fromEntries(
    document.blocks.flatMap((block) =>
      block.kind === 'figures' ? block.items.map((item) => [item.label, item.value]) : [],
    ),
  );
const tableOf = (document: ReportDocument, title: string) => {
  const found = document.blocks.find((block) => block.kind === 'table' && block.title === title);
  return found?.kind === 'table' ? found : undefined;
};
/** The rows of a table as `{ label: value }`. */
const rowsOf = (document: ReportDocument, title: string): Record<string, ReportValue>[] => {
  const table = tableOf(document, title);
  expect(table, title).toBeDefined();
  return (table?.rows ?? []).map((row) =>
    Object.fromEntries(table?.columns.map((column, index) => [column.label, row[index] ?? null]) ?? []),
  );
};
const chartOf = (document: ReportDocument, title: string) => {
  const found = document.blocks.find((block) => block.kind === 'chart' && block.title === title);
  return found?.kind === 'chart'
    ? { labels: found.labels, series: Object.fromEntries(found.series.map((s) => [s.name, s.values])) }
    : undefined;
};
const texts = (document: ReportDocument) =>
  document.blocks
    .flatMap((block) => (block.kind === 'text' ? [block.text] : []))
    .join('\n')
    .replace(/[\u200e\u200f\u2066-\u2069]/g, '');

/** Does something while no role has a permission. */
async function without(permission: string, act: () => Promise<void>): Promise<void> {
  const { results } = await harness.env.DB.prepare(
    'SELECT role_code FROM role_permission WHERE permission_code = ?',
  )
    .bind(permission)
    .all<{ role_code: string }>();
  await sql('DELETE FROM role_permission WHERE permission_code = ?', permission);
  try {
    await act();
  } finally {
    for (const { role_code } of results)
      await sql(
        'INSERT INTO role_permission (role_code, permission_code) VALUES (?, ?)',
        role_code,
        permission,
      );
  }
}

beforeAll(async () => {
  harness = await startIntegrationEnv();
  t = await team();
  const created = await createProject(t.admin.client);
  second = { id: created.id, code: created.code };
  await giveProjectRole(t.officer.id, t.target, second.id, 'supervisor');
  const { client } = t.admin;
  areaId = must(
    await client.call<{ id: string }>('POST', `/projects/${t.projectId}/places`, {
      body: { level: 'area', name: 'Building A' },
    }),
    201,
  ).id;
  settings = must(await client.call<SafetySettingsDto>('GET', '/safety-event-settings'));
  const [category] = must(
    await client.call<InspectionCategoryDto[]>('GET', '/inspection-categories'),
  );
  const template = must(
    await client.call<TemplateDetailDto>('POST', '/inspection-templates', {
      body: { nameEn: 'Scaffold check', nameAr: 'فحص السقالات', categoryId: category?.id },
    }),
    201,
  );
  must(
    await client.call('PUT', `/inspection-templates/${template.id}/draft`, {
      body: {
        content: {
          results: ['pass', 'fail', 'observation', 'not_applicable'],
          scoring: { method: 'percentage', passMark: 80 },
          needsApproval: true,
          areaRequired: false,
          sections: [
            {
              key: crypto.randomUUID(),
              title: { en: 'Scaffold' },
              items: [
                { key: plate, question: { en: 'Base plates in place' } },
                { key: guard, question: { en: 'Guardrails fitted', ar: 'الحواجز مركبة' } },
              ],
            },
          ],
        },
        expectedUpdatedAt: template.draft?.updatedAt,
      },
    }),
  );
  const published = must(
    await client.call<TemplateDetailDto>('POST', `/inspection-templates/${template.id}/publish`),
  );
  inspectionTemplate = { id: template.id, version: published.currentVersionId ?? '' };
  const permits = must(
    await t.officer.client.call<PermitTemplateOptionDto[]>(
      'GET',
      `/projects/${t.projectId}/permit-templates`,
    ),
  );
  const hotWork = permits.find((option) => option.name.en === 'Hot Work')?.id ?? '';
  const version = await harness.env.DB.prepare(
    'SELECT id FROM permit_template_version WHERE template_id = ?',
  )
    .bind(hotWork)
    .first<{ id: string }>();
  permitTemplate = { id: hotWork, version: version?.id ?? '' };
});
afterAll(async () => {
  await harness.dispose();
});

// ---- Who may make which report -----------------------------------------------------------------

describe('PLT-45 the list of reports', () => {
  const listOf = async (who: Person) =>
    must(await who.client.call<ReportListDto>('GET', '/reports'));

  it('has a definition for every report of O-335', () => {
    const keys = new Set(reportDefinitions().map(({ key }) => key));
    expect(LIST_REPORTS.filter((key) => !keys.has(key))).toEqual([]);
    expect(Object.keys(REPORT_FILTERS).sort()).toEqual([...LIST_REPORTS].sort());
  });

  it('offers only what a person may make, with the projects they may choose', async () => {
    const officer = await listOf(t.officer);
    const summary = officer.reports.find(({ key }) => key === 'inspections.summary');
    expect(summary).toMatchObject({ scope: 'projects', period: true, company: false });
    expect(summary?.projectIds).toContain(t.projectId);
    expect(officer.projects.map(({ id }) => id)).toEqual(
      expect.arrayContaining(summary?.projectIds ?? []),
    );
    expect((await listOf(t.worker)).reports).toEqual([]);
    const admin = await listOf(t.admin);
    expect(admin.reports.find(({ key }) => key === 'workforce.summary')).toMatchObject({
      company: true,
      period: false,
      projectIds: [],
    });
    expect(admin.reports.find(({ key }) => key === 'workforce.compliance')?.company).toBe(true);
  });

  it('refuses other people, other projects, unknown filters and a place of several projects', async () => {
    for (const key of LIST_REPORTS) refused(await ask4(t.worker, key), 403);
    refused(await ask4(t.pm, 'actions.summary', { projects: second.id }), 403, 'REPORT_ACCESS_LOST');
    refused(await ask4(t.pm, 'workforce.summary', { projects: undefined }), 403);
    refused(await ask4(t.officer, 'actions.summary', { search: 'crane' }), 422);
    refused(await ask4(t.officer, 'actions.summary', { priority: 'urgent' }), 422);
    refused(
      await ask4(t.admin, 'actions.summary', { projects: `${t.projectId},${second.id}`, place: areaId }),
      422,
    );
  });
});

// ---- US-066 ------------------------------------------------------------------------------------

describe('US-066 inspection reports', () => {
  const inspection = (values: Record<string, unknown>, projectId?: string) =>
    insert('inspection', {
      ...on(projectId),
      template_id: inspectionTemplate.id,
      template_version_id: inspectionTemplate.version,
      status: 'draft',
      inspector_id: t.inspector.id,
      ...values,
    });
  const doneOn = (inspectedOn: string, values: Record<string, unknown> = {}) => ({
    status: 'closed',
    inspected_on: inspectedOn,
    submitted_at: at(inspectedOn),
    submit_count: 1,
    ...values,
  });
  let failed: string;

  beforeAll(async () => {
    // Planned: two in time, one late, one never done, one cancelled.
    failed = await inspection({
      ...doneOn('2026-02-05', { score_percent: 50, score_outcome: 'fail', submit_count: 3 }),
      planned_on: '2026-02-05',
      area_id: areaId,
    });
    await inspection({
      ...doneOn('2026-02-09', { score_percent: 100, score_outcome: 'pass' }),
      planned_on: '2026-02-10',
    });
    await inspection({
      ...doneOn('2026-02-14', { status: 'submitted' }),
      planned_on: '2026-02-12',
      inspector_id: t.supervisor.id,
    });
    await inspection({ planned_on: '2026-02-20' });
    await inspection({ planned_on: '2026-02-21', cancelled_at: at('2026-02-20') });
    // Without a plan: one submitted, and a supervisor's own unfinished draft.
    await inspection(doneOn('2026-02-16', { status: 'approved' }));
    await inspection({ status: 'in_progress', inspected_on: '2026-02-17', inspector_id: t.supervisor.id });
    // Outside the period, and in the other project.
    await inspection({ ...doneOn('2026-02-28'), planned_on: '2026-03-01' });
    await inspection({ planned_on: '2026-02-11' }, second.id);
    // Sent back twice; a withdrawal doesn't count as sent back.
    for (const action of ['inspection.returned', 'inspection.returned', 'inspection.withdrawn'])
      await insert('activity_entry', {
        company_id: t.target.id,
        project_id: t.projectId,
        entity_type: 'inspection',
        entity_id: failed,
        action,
        occurred_at: at('2026-02-06'),
      });
    const result = (inspectionId: string, itemKey: string, value: string) =>
      insert('inspection_item_result', {
        company_id: t.target.id,
        inspection_id: inspectionId,
        item_key: itemKey,
        result: value,
      });
    await result(failed, guard, 'fail');
    await result(failed, plate, 'pass');
    const finding = (inspectionId: string, seq: number, values: Record<string, unknown>) =>
      insert('inspection_finding', {
        company_id: t.target.id,
        project_id: t.projectId,
        inspection_id: inspectionId,
        item_key: `item-${String(seq)}`,
        seq,
        description: `Finding text ${String(seq)}`,
        severity: 'high',
        category_en: 'Scaffolding',
        due_on: '2026-02-20',
        status: 'open',
        ...values,
      });
    const raised = await finding(failed, 1, { status: 'action_raised', severity: 'critical' });
    await finding(failed, 2, { status: 'resolved' });
    await finding(failed, 3, { status: 'no_action', category_en: null });
    await finding(failed, 4, { due_on: '2999-01-01', severity: 'low' });
    await insert('action', {
      ...on(),
      number: 77,
      source_module: 'inspection',
      source_record_id: raised,
      source_label: 'Finding 1',
      type: 'corrective',
      priority: 'critical',
      status: 'closed',
      title: 'Fit the guardrails',
      owner_id: t.worker.id,
      due_on: '2025-01-01',
      created_at: at('2025-01-01'),
      closed_at: at('2025-01-02'),
      completed_at: at('2025-01-02'),
    });
  });

  it('counts planned and unplanned work, with the numbers behind each rate', async () => {
    const document = await preview(t.officer, 'inspections.summary');
    expect(figures(document)).toEqual({
      Total: 5,
      Submitted: 4,
      'Approved or closed': 3,
      Overdue: 1,
      Cancelled: 1,
      'Completion rate': 75,
      'On time': (2 / 3) * 100,
      'Average score': 75,
    });
    expect(texts(document)).toContain('whose day has come (3 of 4).');
    expect(texts(document)).toContain('that were submitted (2 of 3).');
    expect(chartOf(document, 'Planned and submitted per month')).toEqual({
      labels: ['Feb 2026'],
      series: { Planned: [4], Submitted: [4] },
    });
    expect(rowsOf(document, 'By template')).toEqual([
      {
        Template: 'Scaffold check',
        Total: 5,
        Submitted: 4,
        'Average score': 75,
        Passed: 1,
        Failed: 1,
        Findings: 4,
      },
    ]);
    expect(tableOf(document, 'By template')?.links).toEqual([
      `/projects/${t.projectId}/inspections?template=${inspectionTemplate.id}&from=2026-02-01&to=2026-02-28`,
    ]);
    // One project: no table by project.
    expect(tableOf(document, 'By project')).toBeUndefined();
  });

  it('prints a dash instead of a rate when there is nothing to divide by', async () => {
    const document = await preview(t.officer, 'inspections.summary', {
      from: '2025-05-01',
      to: '2025-05-31',
    });
    expect(figures(document)).toMatchObject({ Total: 0, 'Completion rate': null, 'On time': null });
  });

  it('names inspectors only where the reader manages inspections, and says so', async () => {
    const both = await preview(t.admin, 'inspections.summary', {
      projects: `${t.projectId},${second.id}`,
    });
    const inspectors = rowsOf(both, 'By inspector');
    expect(inspectors.map((row) => [row.Assigned, row.Submitted, row['Sent back']])).toEqual(
      expect.arrayContaining([
        [5, 3, 1],
        [1, 1, 0],
      ]),
    );
    expect(rowsOf(both, 'By project').map((row) => [row.Project, row.Total])).toEqual(
      expect.arrayContaining([
        [t.projectCode, 5],
        [second.code, 1],
      ]),
    );
    await without('projects.inspections.manage', async () => {
      const document = await preview(t.officer, 'inspections.summary');
      expect(tableOf(document, 'By inspector')).toBeUndefined();
      expect(figures(document)).toMatchObject({ Total: 5 });
    });
  });

  it('filters by inspector, place and status, and says so in words', async () => {
    const document = await preview(t.officer, 'inspections.summary', {
      place: areaId,
      status: 'closed,approved',
    });
    expect(figures(document)).toMatchObject({ Total: 1, Submitted: 1 });
    expect(document.filters).toEqual([
      { label: 'Place', value: 'Building A' },
      { label: 'Status', value: 'Closed, Approved' },
    ]);
    const gone = await preview(t.officer, 'inspections.summary', { template: crypto.randomUUID() });
    expect(gone.filters).toEqual([{ label: 'Template', value: 'No longer available' }]);
    expect(figures(gone)).toMatchObject({ Total: 0 });
  });

  it('lists findings with their actions, and the items that failed most often', async () => {
    const document = await preview(t.officer, 'inspections.findings');
    expect(figures(document)).toEqual({
      Total: 4,
      Open: 2,
      Resolved: 1,
      'No action needed': 1,
      Overdue: 1,
    });
    expect(chartOf(document, 'By severity')?.series).toEqual({ Findings: [1, 2, 0, 1] });
    expect(chartOf(document, 'By category (10 highest)')).toEqual({
      labels: ['Scaffolding', 'No category'],
      series: { Findings: [3, 1] },
    });
    expect(rowsOf(document, 'Items that failed most often')).toEqual([
      { Template: 'Scaffold check', Item: 'Guardrails fitted', 'Times checked': 1, 'Times failed': 1 },
    ]);
    const [first, ...others] = rowsOf(document, 'Register');
    expect(first).toMatchObject({
      Description: 'Finding text 1',
      Severity: 'Critical',
      Place: 'Building A',
      Status: 'Action raised',
      Action: `${t.projectCode}-ACT-0077`,
    });
    expect(others).toHaveLength(3);
    expect(tableOf(document, 'Register')?.links?.[0]).toContain(
      `/projects/${t.projectId}/inspections/${failed}#finding-`,
    );
    const arabic = await preview(t.officer, 'inspections.findings', { language: 'ar' });
    expect(rowsOf(arabic, 'البنود الأكثر عدم مطابقة')[0]?.['البند']).toBe('الحواجز مركبة');
  });
});

// ---- US-067 ------------------------------------------------------------------------------------

describe('US-067 permit reports', () => {
  const permit = (values: Record<string, unknown>, projectId?: string) =>
    insert('permit', {
      ...on(projectId),
      template_id: permitTemplate.id,
      template_version_id: permitTemplate.version,
      category: 'hot_work',
      status: 'closed',
      description: 'Welding on level 2',
      starts_at: at('2026-02-10', 8),
      ends_at: at('2026-02-10', 16),
      submitted_at: at('2026-02-09'),
      approved_at: at('2026-02-09', 14),
      requester_id: t.supervisor.id,
      field_values: '{}',
      ...values,
    });

  beforeAll(async () => {
    const approved = await permit({ status: 'active', closed_at: at('2026-02-10', 17), extension_count: 1 });
    // Two rounds: sent back after 2 hours, then approved after 4 hours.
    const step = (round: number, decision: string, decidedAt: number) =>
      insert('permit_approval', {
        company_id: t.target.id,
        permit_id: approved,
        step_key: 'unknown-step',
        step_index: 0,
        round,
        decision,
        conditions: '[]',
        decided_by: t.officer.id,
        decided_at: decidedAt,
      });
    const submitted = (round: number, occurredAt: number) =>
      insert('activity_entry', {
        company_id: t.target.id,
        entity_type: 'permit',
        entity_id: approved,
        action: 'permit.submitted',
        snapshot: JSON.stringify({ round }),
        occurred_at: occurredAt,
      });
    await submitted(1, at('2026-02-08', 8));
    await step(1, 'changes_requested', at('2026-02-08', 10));
    await submitted(2, at('2026-02-09', 10));
    await step(2, 'approved', at('2026-02-09', 14));
    for (const hour of [9, 11])
      await insert('permit_suspension', {
        company_id: t.target.id,
        permit_id: approved,
        reason: 'Wind',
        suspended_at: at('2026-02-10', hour),
        suspended_by: t.officer.id,
      });
    await sql("UPDATE permit SET status = 'closed' WHERE id = ?", approved);
    // Past its end, and the job hasn't run: expired without closure all the same.
    await permit({ status: 'active', activated_at: at('2026-02-10', 8), category: 'lifting' });
    await permit({ status: 'pending', approved_at: null, rejected_at: at('2026-02-09', 15) });
    await permit({ status: 'approved', cancelled_at: at('2026-02-09', 16) });
    await permit({ status: 'draft', submitted_at: null, approved_at: null });
    // In force now, submitted long after the period.
    await permit({
      status: 'active',
      submitted_at: Date.now() - 5 * HOUR,
      activated_at: Date.now() - HOUR,
      starts_at: Date.now() - HOUR,
      ends_at: Date.now() + HOUR,
      created_at: Date.now(),
    });
  });

  it('counts a permit once, and rejected and cancelled ones on their own lines', async () => {
    const document = await preview(t.officer, 'permits.summary');
    expect(figures(document)).toEqual({
      Submitted: 4,
      Approved: 2,
      Rejected: 1,
      Cancelled: 1,
      Closed: 1,
      'Expired without closure': 1,
      'Suspended at least once': 1,
      Extended: 1,
    });
    expect(rowsOf(document, 'By category')).toEqual([
      expect.objectContaining({ Category: 'Hot work', Submitted: 3, Approved: 1, Suspensions: 2 }),
      expect.objectContaining({ Category: 'Lifting', 'Expired without closure': 1 }),
    ]);
    expect(rowsOf(document, 'Approval steps')).toEqual([
      {
        Step: '1',
        Decisions: 2,
        'Median wait (hours)': 3,
        'Longest wait (hours)': 4,
        'Changes requested': 1,
        Rejected: 0,
      },
    ]);
  });

  it('registers permits of any day of the period, with the status of this moment', async () => {
    const document = await preview(t.officer, 'permits.register');
    expect(rowsOf(document, 'Register').map((row) => row.Status)).toEqual([
      'Closed',
      'Expired',
      'Rejected',
      'Cancelled',
    ]);
    const words = JSON.stringify(document);
    expect(words).not.toContain('Crew');
    const expired = await preview(t.officer, 'permits.register', { status: 'expired,rejected' });
    expect(figures(expired)).toEqual({ Total: 2 });
  });

  it('shows permits in force now whatever the period, and says so', async () => {
    const document = await preview(t.officer, 'permits.register', { view: 'in_force' });
    expect(rowsOf(document, 'Register').map((row) => row.Status)).toEqual(['In force']);
    expect(document.period).toBeNull();
    expect(texts(document)).toContain('The period is not used here');
  });
});

// ---- US-068 ------------------------------------------------------------------------------------

describe('US-068 safety event reports', () => {
  beforeAll(async () => {
    const typeOf = (family: string) => settings.types.find((type) => type.family === family)?.id;
    const event = (values: Record<string, unknown>, projectId?: string) =>
      insert('safety_event', {
        ...on(projectId),
        type_id: typeOf(String(values.family ?? 'hazard')),
        family: 'hazard',
        title: 'Loose board',
        occurred_at: at('2026-02-10'),
        reported_by: t.worker.id,
        reported_severity: 'low',
        status: 'reported',
        received_at: at('2026-02-10'),
        ...values,
      });
    // 28 February, 23:30 in Riyadh, reported in March: February.
    await event({ occurred_at: at('2026-02-28', 23.5), reported_late: 1, created_at: at('2026-03-02') });
    // 1 March, 00:30 in Riyadh, still February in UTC.
    await event({ occurred_at: at('2026-03-01', 0.5) });
    const incident = await event({
      family: 'incident',
      reported_severity: 'low',
      severity: 'critical',
      status: 'corrective_action',
      title: 'Fall from a ladder',
      damage_details: 'Broken ladder',
    });
    await event({
      family: 'near_miss',
      severity: 'medium',
      status: 'closed',
      closed_at: at('2026-02-14'),
    });
    await event({ family: 'incident', status: 'under_investigation', severity: 'high' });
    await event({ voided_at: at('2026-02-11') });
    await event({ family: 'near_miss' }, second.id);
    const investigation = (eventId: string, values: Record<string, unknown>) =>
      insert('safety_event_investigation', {
        company_id: t.target.id,
        event_id: eventId,
        lead_id: t.officer.id,
        due_on: '2026-02-20',
        ...values,
      });
    await investigation(incident, { completed_at: at('2026-02-18') });
    const open = await harness.env.DB.prepare(
      "SELECT id FROM safety_event WHERE status = 'under_investigation' AND project_id = ?",
    )
      .bind(t.projectId)
      .first<{ id: string }>();
    await investigation(open?.id ?? '', {});
    const listItem = async (list: string) =>
      (
        await harness.env.DB.prepare(
          'SELECT id FROM safety_list_item WHERE company_id = ? AND list = ? ORDER BY position LIMIT 2',
        )
          .bind(t.target.id, list)
          .all<{ id: string }>()
      ).results.map(({ id }) => id);
    for (const category of await listItem('category'))
      await sql(
        'INSERT INTO safety_event_category_link (event_id, category_id, company_id) VALUES (?, ?, ?)',
        incident,
        category,
        t.target.id,
      );
    const [root] = await listItem('root_cause');
    for (const eventId of [incident, open?.id])
      await insert('safety_event_cause', {
        company_id: t.target.id,
        event_id: eventId,
        kind: 'root',
        category_id: root,
        description: 'No inspection of ladders',
        whys: '[]',
      });
    // Sensitive tables: nothing of them may reach a report.
    await insert('safety_event_person', {
      company_id: t.target.id,
      event_id: incident,
      name: 'Hidden Person',
      role: 'injured',
      injury_nature: 'fracture',
      treatment: 'hospital',
      days_lost: 12,
      detail: 'Hidden injury',
    });
    await insert('safety_event_witness', {
      company_id: t.target.id,
      event_id: incident,
      name: 'Hidden Witness',
      statement: 'Hidden statement',
    });
    const recommendation = await insert('safety_event_recommendation', {
      company_id: t.target.id,
      project_id: t.projectId,
      event_id: incident,
      seq: 1,
      kind: 'corrective',
      description: 'Replace ladders',
      status: 'action_raised',
    });
    for (const status of ['open', 'closed'])
      await insert('action', {
        ...on(t.projectId, at('2025-01-05')),
        source_module: 'safety_event',
        source_record_id: recommendation,
        source_label: 'Recommendation 1',
        type: 'corrective',
        priority: 'high',
        status,
        title: 'Replace ladders',
        owner_id: t.worker.id,
        due_on: '2999-01-01',
        ...(status === 'closed'
          ? { closed_at: at('2025-01-06'), completed_at: at('2025-01-06') }
          : {}),
      });
  });

  it('counts events in the month they occurred, by the reviewed severity', async () => {
    const document = await preview(t.officer, 'safety_events.summary');
    expect(figures(document)).toEqual({
      Total: 4,
      Hazards: 1,
      'Near misses': 1,
      Incidents: 2,
      Open: 3,
      Closed: 1,
      'Critical and High': 2,
      'Reported late': 1,
      'Overdue investigations': 1,
    });
    expect(chartOf(document, 'By severity')?.series).toEqual({ Total: [1, 1, 1, 1] });
    expect(texts(document)).toContain('more reported hazards and near misses can mean better reporting');
    expect(texts(document)).toContain('Not reviewed yet: 1.');
    // One event, two categories; and only the completed investigation has causes.
    expect(rowsOf(document, 'By category').map((row) => row.Total)).toEqual([1, 1]);
    expect(rowsOf(document, 'Causes, from completed investigations')).toEqual([
      expect.objectContaining({ Kind: 'Root causes', Count: 1 }),
    ]);
  });

  it('shows months without events as zero, and compares projects', async () => {
    const document = await preview(t.admin, 'safety_events.summary', {
      from: '2026-01-01',
      to: '2026-03-31',
      projects: `${t.projectId},${second.id}`,
    });
    expect(chartOf(document, 'Events per month')).toEqual({
      labels: ['Jan 2026', 'Feb 2026', 'Mar 2026'],
      series: { Hazard: [0, 1, 1], 'Near miss': [0, 2, 0], Incident: [0, 2, 0] },
    });
    const line = rowsOf(document, 'By project').find((row) => row.Project === t.projectCode);
    expect(line).toMatchObject({ Incidents: 2, 'Average days to close': 4 });
  });

  it('never contains people, injuries or witnesses, whoever asks (O-339)', async () => {
    for (const key of ['safety_events.summary', 'safety_events.register'])
      for (const who of [t.admin, t.officer, t.manager]) {
        const words = JSON.stringify(await preview(who, key));
        for (const secret of ['Hidden', 'fracture', 'hospital']) expect(words).not.toContain(secret);
      }
    const register = rowsOf(await preview(t.officer, 'safety_events.register'), 'Register');
    expect(register).toHaveLength(4);
    expect(register.find((row) => row.Title === 'Fall from a ladder')).toMatchObject({
      Severity: 'Critical',
      Status: 'Corrective action',
      'Investigation due': '2026-02-20',
      'Open actions': 1,
    });
  });
});

// ---- US-113 ------------------------------------------------------------------------------------

describe('US-113 action reports', () => {
  let project: { id: string; code: string };
  const action = (values: Record<string, unknown>) =>
    insert('action', {
      ...on(project.id),
      source_module: 'manual',
      source_label: 'manual',
      type: 'corrective',
      priority: 'medium',
      status: 'open',
      title: 'Fix the guard rail',
      owner_id: t.worker.id,
      due_on: day(20),
      ...values,
    });

  beforeAll(async () => {
    const created = await createProject(t.admin.client);
    project = { id: created.id, code: created.code };
    // Raised in January, closed in February after 20 days; completed late.
    await action({
      created_at: at('2026-01-25'),
      status: 'closed',
      priority: 'high',
      completed_at: at('2026-02-12'),
      completed_on_time: 0,
      closed_at: at('2026-02-14'),
    });
    const sentBack = await action({
      source_module: 'permit',
      source_label: 'PTW-0001',
      status: 'completed',
      completed_at: at('2026-02-20'),
      completed_on_time: 1,
      send_back_count: 1,
    });
    await insert('action_update', {
      action_id: sentBack,
      kind: 'send_back',
      created_at: at('2026-02-18'),
      created_by: t.officer.id,
    });
    await action({ due_on: day(-3), priority: 'critical', owner_id: t.supervisor.id });
    await action({ due_on: day(-5), status: 'in_progress', created_at: at('2025-11-01') });
    await action({ voided_at: at('2026-02-11'), due_on: day(-3) });
  });

  it('keeps the figures of the period and of now apart', async () => {
    const document = await preview(t.admin, 'actions.summary', { projects: project.id });
    expect(figures(document)).toEqual({
      Raised: 2,
      Completed: 2,
      Closed: 1,
      'Completed on time': 50,
      'Average closure time (days)': 20,
      'Sent back at least once': 1,
      'Open now': 2,
      'Overdue now': 2,
      'Waiting for verification now': 1,
    });
    expect(texts(document)).toContain('completed in the period (1 of 2).');
    expect(rowsOf(document, 'By source')).toEqual([
      { Source: 'Permits', Raised: 1, Closed: 0, 'Overdue now': 0 },
      { Source: 'Created by hand', Raised: 1, Closed: 1, 'Overdue now': 2 },
    ]);
    expect(chartOf(document, 'Overdue now, by priority')?.series).toEqual({
      'Overdue now': [1, 0, 1, 0],
    });
  });

  it('agrees with the overdue tile of the dashboard', async () => {
    const dashboard = must(
      await t.admin.client.call<ProjectDashboardDto>('GET', `/projects/${project.id}/dashboard`),
    );
    const tile = dashboard.attention.find(
      ({ figure }) => figure === 'overdue_actions',
    );
    expect(tile?.value).toBe(2);
    expect(figures(await preview(t.admin, 'actions.register', { projects: project.id, view: 'overdue' }))).toEqual({
      Total: 2,
    });
  });

  it('marks an owner who left, and prints a dash without completed actions', async () => {
    const leaver = await signedIn(t.target, 'worker');
    await action({ owner_id: leaver.account.id, due_on: day(-1), priority: 'low' });
    await sql("UPDATE user SET status = 'archived' WHERE id = ?", leaver.account.id);
    const document = await preview(t.admin, 'actions.summary', { projects: project.id });
    const gone = rowsOf(document, 'By owner').find((row) => String(row.Owner).includes('no longer active'));
    expect(gone).toMatchObject({ 'Open now': 1, 'Overdue now': 1, Completed: 0, 'On time': null });
    const [, , , low] = rowsOf(document, 'By priority');
    expect(low).toMatchObject({ Priority: 'Low', 'Completed on time': null });
  });

  it('registers open, overdue, closed and raised actions', async () => {
    const register = (view?: string) =>
      preview(t.admin, 'actions.register', { projects: project.id, view });
    const open = await register();
    expect(open.period).toBeNull();
    expect(open.filters).toEqual([{ label: 'Show', value: 'Open' }]);
    expect(rowsOf(open, 'Register').map((row) => row['Days overdue'])).toEqual([5, 3, 1]);
    const closed = await register('closed');
    expect(closed.period).toEqual(FEBRUARY);
    expect(rowsOf(closed, 'Register')).toHaveLength(1);
    expect(rowsOf(await register('raised'), 'Register').map((row) => row.Source)).toEqual(
      expect.arrayContaining(['PTW-0001', 'Created by hand']),
    );
  });
});

// ---- US-114 ------------------------------------------------------------------------------------

describe('US-114 risk assessment register', () => {
  beforeAll(async () => {
    const assessment = (values: Record<string, unknown>) =>
      insert('risk_assessment', {
        ...on(),
        series_id: crypto.randomUUID(),
        revision: 0,
        kind: 'jsa',
        title: 'Lifting beams',
        scope: 'Lifting',
        owner_id: t.officer.id,
        status: 'approved',
        approved_at: at('2026-02-10'),
        matrix_version: 1,
        highest_initial: 'critical',
        highest_residual: 'medium',
        ...values,
      });
    const series = { series_id: crypto.randomUUID(), number: 501 };
    await assessment({ ...series, status: 'superseded', review_due_on: day(-9) });
    const current = await assessment({
      ...series,
      revision: 1,
      status: 'submitted',
      highest_residual: 'high',
      review_due_on: day(-1),
    });
    await insert('risk_assessment_hazard', {
      company_id: t.target.id,
      assessment_id: current,
      step_id: await insert('risk_assessment_step', {
        company_id: t.target.id,
        assessment_id: current,
        title: 'Lift',
      }),
      hazard_type_id: (
        await harness.env.DB.prepare('SELECT id FROM risk_hazard_type LIMIT 1').first<{ id: string }>()
      )?.id ?? (await insert('risk_hazard_type', { company_id: t.target.id })),
      persons_at_risk: '[]',
      residual_band: 'high',
      residual_band_label: JSON.stringify({ en: 'Orange', ar: null }),
    });
    await sql("UPDATE risk_assessment SET status = 'approved' WHERE id = ?", current);
    await assessment({ ...series, revision: 2, status: 'draft', title: 'Hidden draft' });
    await assessment({ review_due_on: day(30) });
    await assessment({ review_due_on: day(31) });
    await assessment({ review_due_on: day(-1), retired_at: at('2026-02-20') });
  });

  it('shows the approved revision in force, never a draft', async () => {
    for (const who of [t.officer, t.admin]) {
      const document = await preview(who, 'risk_assessments.register', {
        from: undefined,
        to: undefined,
      });
      expect(figures(document)).toEqual({
        Total: 3,
        'Past its review date': 1,
        'Review due within 30 days': 1,
        'High and Critical remaining risk': 1,
      });
      expect(document.period).toBeNull();
      expect(texts(document)).toContain('As of ');
      expect(JSON.stringify(document)).not.toContain('Hidden draft');
      // The name of the band as it was rated, not as it is called today.
      expect(rowsOf(document, 'Register').find((row) => String(row.Reference).includes('501'))).toMatchObject({
        'Highest risk after controls': 'Orange',
        State: 'Past its review date',
      });
    }
    expect(
      figures(await preview(t.officer, 'risk_assessments.register', { review: 'soon' })),
    ).toMatchObject({ Total: 1 });
  });
});

describe('US-114 workforce reports', () => {
  let people: { id: string }[];
  const NOW = { from: undefined, to: undefined };
  const record = (memberId: string | undefined, values: Record<string, unknown>) =>
    insert('workforce_record', {
      company_id: t.target.id,
      workforce_member_id: memberId,
      kind: 'certificate',
      type: 'safety_passport',
      created_at: at('2026-02-01'),
      ...values,
    });

  beforeAll(async () => {
    people = await crew(t, ['Karim Adel', 'Omar Said', 'Left Yesterday', 'Archived Person', 'Hala Nour']);
    const [karim, omar, left, archived, hala] = people.map(({ id }) => id);
    await sql('UPDATE workforce_assignment SET end_date = ? WHERE workforce_member_id = ?', day(-1), left);
    await sql('UPDATE workforce_member SET archived_at = ? WHERE id = ?', Date.now(), archived);
    // Hala works on the second project only, Karim on both.
    await sql('UPDATE workforce_assignment SET project_id = ? WHERE workforce_member_id = ?', second.id, hala);
    await insert('workforce_assignment', {
      company_id: t.target.id,
      workforce_member_id: karim,
      project_id: second.id,
      start_date: day(-3),
    });
    await record(karim, { expires_on: day(-1) });
    await record(karim, { expires_on: day(0), type: 'operator_licence' });
    await record(karim, { expires_on: day(-50), replaced_at: Date.now() });
    await record(karim, { expires_on: day(-50), voided_at: Date.now() });
    await record(omar, { no_expiry: 1, type: 'other', name: 'Rope access' });
    await record(omar, { expires_on: day(31), kind: 'training', type: null, name: 'First aid' });
    await record(omar, {
      kind: 'medical',
      type: 'unfit',
      restriction_note: 'Hidden restriction',
      issued_on: day(-400),
      expires_on: day(-35),
    });
    await record(omar, { kind: 'medical', type: 'unfit', issued_on: day(-300), expires_on: day(-2) });
    await record(omar, { kind: 'document', type: 'passport', number: 'A-SECRET', expires_on: day(4) });
    await record(archived, { expires_on: day(-1) });
    await record(hala, { expires_on: day(-1) });
  });

  it('gives a project manager the people of their project, without medical or personal papers', async () => {
    const pm = await preview(t.pm, 'workforce.compliance', NOW);
    expect(figures(pm)).toEqual({ Valid: 2, 'Expiring within 30 days': 1, Expired: 1 });
    expect(rowsOf(pm, 'Register').map((row) => [row.Name, row.Record, row.State])).toEqual([
      ['Karim Adel', 'Safety passport', 'Expired'],
      ['Karim Adel', 'Operator licence', 'Expiring within 30 days'],
    ]);
    // Another project of the same person isn't named.
    expect(JSON.stringify(pm)).not.toContain(second.code);
    expect(texts(pm)).toContain("medical records aren't included");
    const all = rowsOf(await preview(t.pm, 'workforce.compliance', { ...NOW, view: 'all' }), 'Register');
    expect(all.map((row) => row.State)).toEqual(['Expired', 'Expiring within 30 days', 'Valid', 'No expiry']);
  });

  it('shows medical dates only to readers of personal data, and never a result', async () => {
    const document = await preview(t.admin, 'workforce.compliance', { ...NOW, projects: undefined });
    expect(document.projects).toEqual([]);
    const rows = rowsOf(document, 'Register');
    // Of two medical checks only the latest counts.
    expect(rows.filter((row) => row.Record === 'Medical')).toEqual([
      expect.objectContaining({ Name: 'Omar Said', 'Expiry date': day(-2), State: 'Expired' }),
    ]);
    expect(rows.map((row) => row.Name)).toContain('Hala Nour');
    expect(rows.map((row) => row.Name)).not.toContain('Archived Person');
    const words = JSON.stringify(document);
    for (const secret of ['nfit', 'Hidden restriction', 'A-SECRET', 'EG"']) expect(words).not.toContain(secret);
  });

  it('marks a file with medical dates, and closes it when the right to them is lost', async () => {
    const asked = must(await ask(t.admin, { reportKey: 'workforce.compliance' }), 202);
    expect(asked).toMatchObject({ projects: [], from: null, to: null });
    await build(asked.id);
    const done = await run(t.admin, asked.id);
    expect(done.state).toBe('ready');
    expect(done.fileName).toMatch(/Certification and medical status \d{4}-\d{2}-\d{2}\.pdf$/);
    expect(wordsOf(pages.at(-1) ?? '')).toContain('Whole company');
    const entry = await harness.env.DB.prepare(
      "SELECT new_value FROM audit_log WHERE action = 'report.created' AND entity_id = ?",
    )
      .bind(asked.id)
      .first<{ new_value: string }>();
    expect(entry?.new_value).toContain('workforce.personal.view');
    const content = () => t.admin.client.raw('GET', `/report-runs/${asked.id}/content`);
    expect((await content()).status).toBe(200);
    // The same person, now only a reader of the directory.
    const waiting = must(await ask(t.admin, { reportKey: 'workforce.compliance' }), 202);
    await without('workforce.personal.view', async () => {
      expect((await content()).status).toBe(403);
      await build(waiting.id);
      expect(await run(t.admin, waiting.id)).toMatchObject({
        state: 'failed',
        failure: 'access_changed',
      });
    });
  });

  it('summarises the company as it is now', async () => {
    const document = await preview(t.admin, 'workforce.summary', { ...NOW, projects: undefined });
    expect(figures(document)).toEqual({
      Total: 4,
      Active: 4,
      'On leave': 0,
      Suspended: 0,
      'Added in the last 30 days': 4,
      'Not assigned to any project': 1,
    });
    const projects = Object.fromEntries(
      rowsOf(document, 'By project').map((row) => [row.Project, row.People]),
    );
    expect(projects).toEqual({ [t.projectCode]: 2, [second.code]: 2 });
    expect(rowsOf(document, 'By position (20 highest)')).toEqual([
      { Position: 'Welder', People: 4, Active: 4 },
    ]);
    expect(JSON.stringify(document)).not.toContain('EG');
  });
});

// ---- Every report ------------------------------------------------------------------------------

describe('every list report', () => {
  it.each(COMPANY_ROLES)('counts what the list with the same filters shows: %s', async (role) => {
    const { account, client } = await signedIn(t.target, role);
    if ((PROJECT_ROLES as readonly string[]).includes(role))
      await giveProjectRole(account.id, t.target, t.projectId, role);
    const who: Person = { id: account.id, client };
    const offered = new Set(
      must(await client.call<ReportListDto>('GET', '/reports')).reports.map(({ key }) => key),
    );
    // Only these lists look at a period; the others show how things are now.
    const year = 'from=2026-01-01&to=2026-12-31';
    const cases: [string, Query, string][] = [
      ['inspections.summary', { status: 'closed' }, `inspections?status=closed&${year}`],
      ['permits.register', { view: 'in_force' }, 'permits?filter=in_force'],
      ['permits.register', { view: 'expired_open' }, 'permits?filter=expired_open'],
      ['safety_events.register', {}, `safety-events?${year}`],
      ['safety_events.summary', { severity: 'critical' }, `safety-events?severity=critical&${year}`],
      ['actions.register', { view: 'overdue' }, 'actions?due=overdue'],
      ['risk_assessments.register', { review: 'overdue' }, 'risk-assessments?filter=review_overdue'],
    ];
    for (const [key, query, list] of cases) {
      const answer = await ask4(who, key, { from: '2026-01-01', to: '2026-12-31', ...query });
      if (!offered.has(key)) {
        refused(answer, 403);
        continue;
      }
      const page = must(
        await client.call<{ total?: number; items: unknown[] }>(
          'GET',
          `/projects/${t.projectId}/${list}`,
        ),
      );
      expect(figures(must(answer).document).Total, `${key} ${list}`).toBe(
        page.total ?? page.items.length,
      );
    }
    expect(offered.size > 0).toBe(
      (await harness.env.DB.prepare(
        "SELECT 1 FROM role_permission WHERE role_code = ? AND permission_code = 'projects.reports.create'",
      )
        .bind(role)
        .first()) !== null,
    );
  });

  it('has a page in both languages, and a file that says the same', async () => {
    for (const key of LIST_REPORTS)
      for (const language of ['en', 'ar'] as const) {
        const period = key.startsWith('workforce') || key.startsWith('risk') ? {} : FEBRUARY;
        const document = await preview(t.admin, key, {
          language,
          projects: undefined,
          ...(period === FEBRUARY ? {} : { from: undefined, to: undefined }),
        });
        expect(document.blocks.filter((block) => block.kind === 'chart').length).toBeLessThanOrEqual(3);
        for (const block of document.blocks)
          if (block.kind === 'table') {
            for (const row of block.rows) expect(row).toHaveLength(block.columns.length);
            if (block.links) expect(block.links).toHaveLength(block.rows.length);
          }
        // Nothing untranslated: a missing value or an internal key.
        expect(JSON.stringify(document)).not.toMatch(/undefined|\{\w+\}|NaN/);
      }
    // One of them all the way to its page.
    const asked = must(
      await ask(t.officer, { reportKey: 'permits.register', ...FEBRUARY, projectIds: [t.projectId], language: 'ar' }),
      202,
    );
    await build(asked.id);
    const html = pages.at(-1) ?? '';
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('<body class="wide">');
    expect(wordsOf(html)).toContain('سجل التصاريح');
  });

  it('says how many rows there are when they are too many for a page', async () => {
    const { id } = await createProject(t.admin.client);
    await sql(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1001)
       INSERT INTO action (id, company_id, project_id, number, source_module, source_label, type, priority, status, title, search_key, owner_id, due_on, created_at, updated_at, created_by)
       SELECT 'many-' || i, ?, ?, i, 'manual', 'manual', 'corrective', 'low', 'open', 'Action ' || i, '', ?, ?, ?, ?, ? FROM n`,
      t.target.id, id, t.officer.id, addIsoDays(FEBRUARY.to, 1), at('2026-02-03'), at('2026-02-03'), t.officer.id,
    );
    const answer = await ask4(t.admin, 'actions.register', { projects: id });
    refused(answer, 422, 'REPORT_TOO_LARGE');
    expect(JSON.stringify(answer.body.error)).toContain('1001');
    // One less fits, over two pages of rows.
    await sql("DELETE FROM action WHERE id = 'many-1'");
    expect(rowsOf(await preview(t.admin, 'actions.register', { projects: id }), 'Register')).toHaveLength(1000);
  });
});
