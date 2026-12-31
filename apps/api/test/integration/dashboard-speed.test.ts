import { afterAll, beforeAll, expect, it } from 'vitest';
import type { CompanyDashboardDto, MyDashboardDto, ProjectDashboardDto, ReportPreviewDto } from '@hse/shared';

import { day as day366, teamHelpers } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, sql } = teamHelpers(() => harness);
beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

/** PLT-46: 50 projects with 10,000 records answer in under a second (O-352's target). */
it('stays fast with 50 projects and 10,000 records', async () => {
  const t = await team();
  const company = t.target.id;
  // The first reader creates the company's event types and permit templates.
  await t.admin.client.call('GET', '/safety-event-settings');
  await t.officer.client.call('GET', `/projects/${t.projectId}/permit-templates`);
  const now = Date.now();
  /** The other required columns, with an empty value: the dashboards don't read them. */
  const rest = async (table: string, given: string) => {
    const info = await harness.env.DB.prepare(`PRAGMA table_info(${table})`).all<{
      name: string;
      type: string;
      notnull: number;
      dflt_value: string | null;
    }>();
    const names = given.split(/,\s*/);
    const missing = info.results.filter(
      (c) => c.notnull === 1 && c.dflt_value === null && !names.includes(c.name),
    );
    return {
      names: [given, ...missing.map((c) => c.name)].join(', '),
      values: missing.map((c) => (c.type.toLowerCase() === 'integer' ? ', 0' : ", ''")).join(''),
    };
  };
  const ids = `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)`;
  const more1 = await rest('project', 'id, company_id, code, name, client_name, country_code, start_date, status, status_changed_at, created_at, updated_at');
  await sql(
    `${ids} INSERT INTO project (${more1.names})
     SELECT 'speed-' || i, ?, 'S' || i, 'Project ' || i, 'Client', 'SA', '2026-01-01', 'active', ?, ?, ?${more1.values} FROM n`,
    49, company, now, now, now,
  );
  const project = `CASE WHEN i % 50 = 0 THEN '${t.projectId}' ELSE 'speed-' || (i % 50) END`;
  const day = `date('now', ((i % 60) - 30) || ' days')`;
  const more2 = await rest('action', 'id, company_id, project_id, number, source_module, source_label, type, priority, status, title, owner_id, due_on, created_at, updated_at, created_by');
  await sql(
    `${ids} INSERT INTO action (${more2.names})
     SELECT 'sa-' || i, ?, ${project}, i, 'manual', 'Manual', 'corrective', 'medium',
       CASE i % 3 WHEN 0 THEN 'open' WHEN 1 THEN 'in_progress' ELSE 'closed' END, 'Action ' || i, ?, ${day}, ? - i * 3600000, ?, ?${more2.values} FROM n`,
    4000, company, t.officer.id, now, now, t.admin.id,
  );
  const type = await harness.env.DB.prepare('SELECT id FROM safety_event_type WHERE company_id = ? LIMIT 1')
    .bind(company)
    .first<{ id: string }>();
  const more3 = await rest('safety_event', 'id, company_id, project_id, number, type_id, family, title, occurred_at, reported_by, reported_severity, status, received_at, created_at, updated_at, created_by');
  await sql(
    `${ids} INSERT INTO safety_event (${more3.names})
     SELECT 'se-' || i, ?, ${project}, i, ?, CASE i % 3 WHEN 0 THEN 'hazard' WHEN 1 THEN 'near_miss' ELSE 'incident' END,
       'Event ' || i, ? - i * 7200000, ?, 'high', CASE i % 2 WHEN 0 THEN 'reported' ELSE 'closed' END, ?, ?, ?, ?${more3.values} FROM n`,
    3000, company, type?.id, now, t.worker.id, now, now, now, t.worker.id,
  );
  const template = await harness.env.DB.prepare(
    'SELECT v.id AS version, v.template_id AS id FROM permit_template_version v JOIN permit_template p ON p.id = v.template_id WHERE p.company_id = ? LIMIT 1',
  )
    .bind(company)
    .first<{ id: string; version: string }>();
  const more4 = await rest('permit', 'id, company_id, project_id, number, template_id, template_version_id, category, status, description, starts_at, ends_at, activated_at, requester_id, field_values, submitted_at, created_at, updated_at, created_by');
  await sql(
    `${ids} INSERT INTO permit (${more4.names})
     SELECT 'pt-' || i, ?, ${project}, i, ?, ?, 'hot_work', CASE i % 3 WHEN 0 THEN 'pending' WHEN 1 THEN 'active' ELSE 'closed' END,
       'Permit ' || i, ?, ? + i * 60000, ?, ?, '{}', ? - i * 3600000, ?, ?, ?${more4.values} FROM n`,
    3000, company, template?.id, template?.version, now, now, now, t.supervisor.id, now, now, now, t.supervisor.id,
  );

  const measure = async <T>(path: string, limit = 1000) => {
    const times: number[] = [];
    let data: T | undefined;
    for (let run = 0; run < 5; run += 1) {
      const start = performance.now();
      const answer = await t.admin.client.call<T>('GET', path);
      times.push(performance.now() - start);
      expect(answer.status).toBe(200);
      data = answer.body.data;
    }
    const median = Math.round(times.sort((a, b) => a - b)[2] ?? 0);
    console.log(`${path}: ${String(median)} ms`);
    expect(median).toBeLessThan(limit);
    return data as T;
  };
  const overview = await measure<CompanyDashboardDto>('/dashboard/company');
  expect(overview.projects).toHaveLength(50);
  expect(overview.unavailable).toEqual([]);
  expect((await measure<MyDashboardDto>('/dashboard/me')).unavailable).toEqual([]);
  expect((await measure<ProjectDashboardDto>(`/projects/${t.projectId}/dashboard`)).unavailable).toEqual([]);

  // The previews of the summaries, over a year and every project (US-066 - US-068, US-113).
  const period = `from=${day366(-364)}&to=${day366(0)}`;
  for (const key of ['actions.summary', 'safety_events.summary', 'permits.summary']) {
    const { document } = await measure<ReportPreviewDto>(
      `/reports/${key}/preview?language=en&${period}`,
      2000,
    );
    const [first] = document.blocks.flatMap((block) => (block.kind === 'figures' ? block.items : []));
    expect(Number(first?.value)).toBeGreaterThan(2900);
  }
  // Loading the records and 30 requests take longer than the usual limit in a full run.
}, 120_000);
