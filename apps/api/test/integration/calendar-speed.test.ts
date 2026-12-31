import type { ActivityCenterPageDto, CalendarDaysDto, CalendarEntriesDto } from '@hse/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { day, teamHelpers } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, sql } = teamHelpers(() => harness);
beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

const ids = 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)';
/** The other required columns, with an empty value: these pages don't read them. */
async function fill(table: string, columns: Record<string, string>, count: number, ...bind: unknown[]) {
  const info = await harness.env.DB.prepare(`PRAGMA table_info(${table})`).all<{
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
  }>();
  const missing = info.results.filter(
    (c) => c.notnull === 1 && c.dflt_value === null && !(c.name in columns),
  );
  const all = {
    ...columns,
    ...Object.fromEntries(missing.map((c) => [c.name, c.type.toLowerCase() === 'integer' ? '0' : "''"])),
  };
  // Two parts: one statement of 10,000 rows can be too much for the local database.
  await sql(
    `${ids} INSERT INTO ${table} (${Object.keys(all).join(', ')}) SELECT ${Object.values(all).join(', ')} FROM n`,
    count,
    ...bind,
  );
}

/** US-118, US-119: a month and a page of activity answer in under a second. */
it('stays fast with 50 projects, 10,000 records of each main type and 200,000 activities', async () => {
  const t = await team();
  const company = `'${t.target.id}'`;
  await t.officer.client.call('GET', `/projects/${t.projectId}/permit-templates`);
  const [category] = (await t.admin.client.call<{ id: string }[]>('GET', '/inspection-categories')).body.data;
  const template = (
    await t.admin.client.call<{ id: string }>('POST', '/inspection-templates', {
      body: { nameEn: 'Daily check', categoryId: category?.id },
    })
  ).body.data.id;
  const version = async (table: string, where: string) =>
    (await harness.env.DB.prepare(
      `SELECT v.id AS version, v.template_id AS id FROM ${table} v WHERE ${where} LIMIT 1`,
    ).first<{ id: string; version: string }>()) ?? { id: '', version: '' };
  const forInspections = await version('inspection_template_version', `v.template_id = '${template}'`);
  const forPermits = await version(
    'permit_template_version',
    `v.template_id IN (SELECT id FROM permit_template WHERE company_id = ${company})`,
  );
  const now = Date.now();
  await fill(
    'project',
    {
      id: "'speed-' || i",
      company_id: company,
      code: "'S' || i",
      name: "'Project ' || i",
      status: "'active'",
      expected_end_date: `date('now', (i % 60 - 30) || ' days')`,
    },
    49,
  );
  // Ten weeks of records on both sides of today.
  const on = (prefix: string) => ({
    id: `'${prefix}-' || i`,
    company_id: company,
    project_id: `CASE WHEN i % 50 = 0 THEN '${t.projectId}' ELSE 'speed-' || (i % 50) END`,
    number: 'i',
  });
  const date = `date('now', (i % 140 - 70) || ' days')`;
  const instant = `(${String(now)} + (i % 140 - 70) * 86400000 + (i % 9) * 3600000)`;
  await fill('action', { ...on('a'), status: "'open'", title: "'Action ' || i", owner_id: `'${t.officer.id}'`, due_on: date }, 10_000);
  await fill(
    'inspection',
    {
      ...on('i'),
      template_id: `'${forInspections.id}'`,
      template_version_id: `'${forInspections.version}'`,
      status: "'draft'",
      inspector_id: `'${t.inspector.id}'`,
      planned_on: date,
    },
    10_000,
  );
  await fill(
    'permit',
    {
      ...on('p'),
      template_id: `'${forPermits.id}'`,
      template_version_id: `'${forPermits.version}'`,
      category: "'hot_work'",
      status: "'active'",
      description: "'Permit ' || i",
      starts_at: instant,
      ends_at: `${instant} + 43200000`,
      field_values: "'{}'",
    },
    10_000,
  );
  await fill(
    'toolbox_talk',
    { ...on('t'), status: "'completed'", topic_title: "'{\"en\":\"Heat\"}'", talk_date: date, starts_at: instant },
    10_000,
  );
  for (let part = 0; part < 4; part += 1)
    await fill(
      'activity_entry',
      {
        id: `printf('%08x-0000-4000-8000-%012x', ${String(part)}, i)`,
        company_id: company,
        project_id: `CASE WHEN i % 50 = 0 THEN '${t.projectId}' ELSE 'speed-' || (i % 50) END`,
        action: "CASE i % 3 WHEN 0 THEN 'action.created' WHEN 1 THEN 'permit.submitted' ELSE 'project.created' END",
        entity_type: "'project'",
        entity_id: "'speed-1'",
        actor_user_id: `'${t.officer.id}'`,
        occurred_at: `${String(now)} - i * 60000 - ${String(part * 15_000)}`,
      },
      50_000,
    );

  const measure = async <T>(who: typeof t.admin, path: string) => {
    const times: number[] = [];
    let data: T | undefined;
    for (let run = 0; run < 5; run += 1) {
      const start = performance.now();
      const answer = await who.client.call<T>('GET', path);
      times.push(performance.now() - start);
      expect(answer.status).toBe(200);
      data = answer.body.data;
    }
    const median = Math.round(times.sort((a, b) => a - b)[2] ?? 0);
    console.log(`${path}: ${String(median)} ms`);
    expect(median).toBeLessThan(1000);
    return data as T;
  };
  const month = `from=${day(-20)}&to=${day(21)}`;
  const all = await measure<CalendarDaysDto>(t.admin, `/calendar/days?scope=projects&${month}`);
  expect(all.unavailable).toEqual([]);
  expect(all.days).toHaveLength(42);
  await measure(t.admin, `/calendar/days?scope=projects&lines=3&${month}`);
  await measure(t.officer, `/calendar/days?scope=mine&${month}`);
  await measure(t.admin, `/calendar/days?scope=projects&project=${t.projectId}&${month}`);
  const week = `from=${day(0)}&to=${day(6)}`;
  const entries = await measure<CalendarEntriesDto>(t.admin, `/calendar/entries?scope=projects&${week}`);
  expect([entries.items.length, entries.more, entries.unavailable]).toEqual([100, true, []]);
  await measure(t.admin, `/calendar/entries?scope=projects&${week}&page=10`);

  const page = await measure<ActivityCenterPageDto>(t.admin, '/activity');
  expect(page.items).toHaveLength(25);
  await measure(t.admin, `/activity?before=${page.nextBefore ?? ''}`);
  await measure(t.admin, `/activity?project=${t.projectId}`);
  await measure(t.officer, '/activity?group=project');
  await measure(t.admin, `/activity?person=${t.worker.id}`);
}, 180_000);
