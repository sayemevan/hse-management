import {
  addIsoDays,
  type NotificationPageDto,
  REPORT_LIMITS,
  type ReportListDto,
  type ReportPreviewDto,
  type ReportRunDto,
  type ReportRunPageDto,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { reportPurgeJob, reportRecoverJob } from '../../src/modules/report';
import { PdfUnavailableError, registerReport } from '../../src/platform/reporting';
import { PDF } from '../support/files';
import { reportHelpers } from '../support/reports';
import { must, type Person, refused, type Team, teamHelpers, today } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
let t: Team;
const helpers = teamHelpers(() => harness);
const { team, createProject, giveProjectRole, makeReadOnly, signedIn, jobContext, sql } = helpers;
const { pages, build, ask, run } = reportHelpers(() => harness);

/** The register of this test: `rows` lines about the chosen projects. */
let rows = 2;
let leaving: (() => Promise<void>) | null = null;
registerReport({
  key: 'tests.register',
  scope: 'projects',
  permission: 'projects.actions.view',
  formats: ['pdf'],
  filters: z.object({ status: z.enum(['open', 'closed']).optional() }).strict(),
  count: () => Promise.resolve(rows),
  build: async (input) => {
    await leaving?.();
    return {
      title: input.language === 'ar' ? 'سجل الاختبار' : 'Test register',
      reference: null,
      status: null,
      everyPage: [],
      projects: input.projects.map(({ code, name }) => ({ code, name })),
      period: { from: input.from, to: input.to },
      filters: input.filters.status ? [{ label: 'Status', value: input.filters.status }] : [],
      blocks: [
        {
          kind: 'table',
          title: 'Lines',
          columns: [
            { key: 'n', label: 'No.', type: 'number' },
            { key: 'note', label: 'Note', type: 'text' },
          ],
          rows: Array.from({ length: rows }, (_, i) => [i + 1, '<script>alert("x")</script>']),
          empty: 'No records match these filters',
        },
      ],
    };
  },
});

const range = { from: '2026-02-01', to: '2026-02-28' };
const register = (who: Person, body: Record<string, unknown> = {}) =>
  ask(who, { reportKey: 'tests.register', ...range, projectIds: [t.projectId], ...body });
const count = async (query: string, ...values: unknown[]) =>
  (await harness.env.DB.prepare(query).bind(...values).first<{ n: number }>())?.n ?? 0;
const notices = async (who: Person) =>
  must(await who.client.call<NotificationPageDto>('GET', '/notifications')).items.filter((item) =>
    item.type.startsWith('report.'),
  );
const content = (who: Person, id: string) => who.client.raw('GET', `/report-runs/${id}/content`);

beforeAll(async () => {
  harness = await startIntegrationEnv();
  t = await team();
});
afterAll(async () => {
  await harness.dispose();
});

describe('PLT-45 asking for a report', () => {
  it('stores what was asked, builds it once and gives the file only to its maker', async () => {
    const asked = must(await register(t.officer), 202);
    expect(asked).toMatchObject({ state: 'queued', from: range.from, fileName: null });
    expect(harness.jobs.reports.at(-1)).toEqual({ type: 'report.generate', runId: asked.id });
    expect((await content(t.officer, asked.id)).status).toBe(409);

    const before = pages.length;
    expect(await build(asked.id)).toEqual({ kind: 'done' });
    expect(await build(asked.id)).toEqual({ kind: 'done' });
    expect(pages.length).toBe(before + 1);

    const done = await run(t.officer, asked.id);
    expect(done).toMatchObject({
      state: 'ready',
      rows: 2,
      fileName: `${t.projectCode} Test register 2026-02.pdf`,
      reference: asked.id.slice(0, 8),
    });
    const file = await content(t.officer, asked.id);
    expect(file.status).toBe(200);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF('report'));
    expect(file.headers.get('cache-control')).toBe('private, no-store');
    expect(file.headers.get('content-disposition')).toContain('attachment');
    // Another person, even the administrator: not found.
    refused(await t.admin.client.call('GET', `/report-runs/${asked.id}`), 404);
    expect((await content(t.admin, asked.id)).status).toBe(404);
    // The general file address doesn't serve it either.
    const row = await harness.env.DB.prepare('SELECT file_id FROM report_run WHERE id = ?')
      .bind(asked.id)
      .first<{ file_id: string }>();
    expect((await t.officer.client.raw('GET', `/files/${row?.file_id ?? ''}`)).status).toBe(404);
    for (const action of ['report.created', 'report.downloaded'])
      expect(
        await count(
          'SELECT count(*) AS n FROM audit_log WHERE action = ? AND entity_id = ?',
          action,
          asked.id,
        ),
      ).toBe(1);
  });

  it('writes the page with the period, the filters in words and every text escaped', async () => {
    const asked = must(await register(t.officer, { filters: { status: 'open' } }), 202);
    await build(asked.id);
    const html = pages.at(-1) ?? '';
    expect(html).toContain('1 Feb 2026');
    expect(html).toContain('28 Feb 2026');
    expect(html).toContain('<bdi>Status</bdi>: <bdi>open</bdi>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain(`Report \u2066${asked.reference}\u2069`);
  });

  it('refuses wrong periods, unknown filters, formats and reports', async () => {
    refused(await register(t.officer, { from: '2026-03-01', to: '2026-02-01' }), 422);
    refused(
      await register(t.officer, { from: '2026-01-01', to: addIsoDays('2026-01-01', 366) }),
      422,
    );
    must(await register(t.officer, { from: '2026-01-01', to: addIsoDays('2026-01-01', 365) }), 202);
    refused(await register(t.officer, { from: undefined }), 422);
    refused(await register(t.officer, { filters: { colour: 'red' } }), 422);
    refused(await register(t.officer, { format: 'xlsx' }), 422);
    refused(await ask(t.officer, { reportKey: 'tests.unknown', ...range }), 404);
    await sql("UPDATE report_run SET state = 'failed' WHERE state = 'queued'");
  });

  it('names the number and the limit when there are too many rows', async () => {
    rows = 1_001;
    const result = await register(t.officer);
    refused(result, 422, 'REPORT_TOO_LARGE');
    expect(result.body.error.params).toEqual({ count: 1_001, limit: 1_000 });
    rows = 1_000;
    const asked = must(await register(t.officer), 202);
    // One more record between the request and the build.
    rows = 1_001;
    await build(asked.id);
    expect(await run(t.officer, asked.id)).toMatchObject({ state: 'failed', failure: 'too_large' });
    rows = 2;
  });

  it('answers a repeated request with the same run', async () => {
    const key = crypto.randomUUID();
    const send = () =>
      t.officer.client.raw('POST', '/report-runs', {
        body: JSON.stringify({
          reportKey: 'tests.register',
          format: 'pdf',
          language: 'en',
          ...range,
        }),
        headers: { 'content-type': 'application/json', 'Idempotency-Key': key },
      });
    const first = await send();
    const second = await send();
    expect([first.status, second.status]).toEqual([202, 200]);
    const [a, b] = [
      await first.json<{ data: ReportRunDto }>(),
      await second.json<{ data: ReportRunDto }>(),
    ];
    expect(b.data.id).toBe(a.data.id);
    await build(a.data.id);
  });

  it('allows three unfinished reports, and fifty a day', async () => {
    const own = await helpers.signedIn(t.target, 'hse_manager');
    const who = { id: own.account.id, client: own.client };
    const open = [];
    for (let i = 0; i < REPORT_LIMITS.runsAtOnce; i += 1)
      open.push(must(await register(who), 202).id);
    const fourth = await register(who);
    refused(fourth, 429, 'REPORT_LIMIT');
    expect(fourth.body.error.params?.kind).toBe('at_once');
    for (const id of open) await build(id);
    const statement = `INSERT INTO report_run (id, company_id, user_id, report_key, format, language, filters, state, created_at)
      SELECT lower(hex(randomblob(16))), company_id, user_id, report_key, format, language, filters, 'failed', created_at FROM report_run WHERE id = ?`;
    for (let i = open.length; i < REPORT_LIMITS.runsPerDay; i += 1) await sql(statement, open[0]);
    const over = await register(who);
    refused(over, 429, 'REPORT_LIMIT');
    expect(over.body.error.params?.kind).toBe('day');
  });
});

describe('T-165 access is checked three times', () => {
  it('only with the report permission and the module, in every project', async () => {
    refused(await register(t.worker), 403);
    refused(await register(t.supervisor), 403);
    const other = await createProject(t.admin.client);
    refused(
      await register(t.officer, { projectIds: [t.projectId, other.id] }),
      403,
      'REPORT_ACCESS_LOST',
    );
    // Without a choice: exactly the projects this person may report on.
    const mine = must(await register(t.officer, { projectIds: undefined }), 202);
    expect(mine.projects.map((p) => p.id)).toEqual([t.projectId]);
    const all = must(await register(t.manager, { projectIds: undefined }), 202);
    expect(all.projects.map((p) => p.id).sort()).toEqual([t.projectId, other.id].sort());
    await build(mine.id);
    await build(all.id);
  });

  it('fails a queued report and closes a finished one when the project is lost', async () => {
    const project = await createProject(t.admin.client);
    const { account, client } = await signedIn(t.target, 'safety_officer');
    await giveProjectRole(account.id, t.target, project.id, 'safety_officer');
    const who: Person = { id: account.id, client };
    const finished = must(await register(who, { projectIds: [project.id] }), 202);
    await build(finished.id);
    expect((await content(who, finished.id)).status).toBe(200);
    const queued = must(await register(who, { projectIds: [project.id] }), 202);

    await sql('DELETE FROM user_role WHERE user_id = ? AND project_id = ?', who.id, project.id);
    await build(queued.id);
    expect(await run(who, queued.id)).toMatchObject({ state: 'failed', failure: 'access_changed' });
    const refusedFile = await content(who, finished.id);
    expect(refusedFile.status).toBe(403);
    expect((await refusedFile.json<{ error: { code: string } }>()).error.code).toBe(
      'REPORT_ACCESS_LOST',
    );
  });

  it('lists the reports and builds the same document for the page', async () => {
    const list = async (who: Person) =>
      must(await who.client.call<ReportListDto>('GET', '/reports'));
    expect((await list(t.officer)).reports).toContainEqual({
      key: 'tests.register',
      scope: 'projects',
      period: true,
      company: false,
      projectIds: [t.projectId],
      formats: ['pdf'],
    });
    expect(await list(t.officer)).toHaveProperty('mayReport', true);
    expect(await list(t.worker)).toEqual({
      reports: [],
      projects: [],
      exports: [],
      mayReport: false,
    });
    const path = `/reports/tests.register/preview?language=ar&from=2026-02-01&to=2026-02-28&projects=${t.projectId}&status=open`;
    const preview = must(await t.officer.client.call<ReportPreviewDto>('GET', path));
    expect(preview.document.title).toBe('سجل الاختبار');
    expect(preview.document.filters).toEqual([{ label: 'Status', value: 'open' }]);
    expect(preview.rows).toBe(2);
    refused(await t.worker.client.call('GET', path), 403);
    refused(await t.officer.client.call('GET', '/reports/inspections.record/preview?language=en'), 404);
  });
});

describe('T-169, T-170 building', () => {
  it('tries an unreachable PDF service three times and then says so', async () => {
    const asked = must(await register(t.officer), 202);
    const renderer = { render: () => Promise.reject(new PdfUnavailableError('down')) };
    expect(await build(asked.id, { renderer })).toMatchObject({ kind: 'retry' });
    expect(await run(t.officer, asked.id)).toMatchObject({ state: 'queued' });
    expect(await build(asked.id, { renderer })).toMatchObject({ kind: 'retry' });
    expect(await build(asked.id, { renderer })).toEqual({ kind: 'done' });
    expect(await run(t.officer, asked.id)).toMatchObject({
      state: 'failed',
      failure: 'pdf_unavailable',
    });
  });

  it('notifies the person who asked, and not one who is watching', async () => {
    const watched = must(await register(t.pm), 202);
    await build(watched.id);
    await run(t.pm, watched.id);
    const away = must(await register(t.pm), 202);
    await build(away.id);
    const unread = (await notices(t.pm)).filter((item) => item.readAt === null);
    expect(unread).toHaveLength(1);
    expect(unread[0]).toMatchObject({ type: 'report.ready' });
    const opened = must(
      await t.pm.client.call<{ route: string }>('GET', `/notifications/${unread[0]?.id ?? ''}/open`),
    );
    expect(opened.route).toBe(`/reports/runs?run=${away.id}`);
  });

  it('keeps no file when the run ended while it was built', async () => {
    const asked = must(await register(t.officer), 202);
    const files = () => count("SELECT count(*) AS n FROM file WHERE category = 'report_file'");
    const before = await files();
    leaving = () =>
      sql(
        "UPDATE report_run SET state = 'failed', error_code = 'timeout', finished_at = 1 WHERE id = ?",
        asked.id,
      );
    expect(await build(asked.id)).toEqual({ kind: 'done' });
    leaving = null;
    expect(await run(t.officer, asked.id)).toMatchObject({ state: 'failed', failure: 'timeout' });
    expect(await files()).toBe(before);
    const stored = await harness.env.FILES.list({
      prefix: `companies/${t.target.id}/report_file/`,
    });
    expect(stored.objects).toHaveLength(
      await count(
        "SELECT count(*) AS n FROM file WHERE category = 'report_file' AND company_id = ?",
        t.target.id,
      ),
    );
  });

  it('never changes a finished run or what was asked for', async () => {
    const asked = must(await register(t.officer), 202);
    await expect(
      sql("UPDATE report_run SET filters = '{}', date_from = '2020-01-01' WHERE id = ?", asked.id),
    ).rejects.toThrow('a report keeps what was asked for');
    await build(asked.id);
    for (const change of ["state = 'queued'", "checksum = 'x'", 'file_id = NULL'])
      await expect(
        sql(`UPDATE report_run SET ${change} WHERE id = ?`, asked.id),
      ).rejects.toThrow('a finished report never changes');
  });

  it('sends lost messages again and ends what waited for over an hour', async () => {
    const asked = must(await register(t.officer), 202);
    const later = (minutes: number) => jobContext(() => Date.now() + minutes * 60_000);
    const sent = () => harness.jobs.reports.filter((job) => job.runId === asked.id).length;
    await reportRecoverJob.run(later(2));
    expect(sent()).toBe(1);
    await reportRecoverJob.run(later(10));
    expect(sent()).toBe(2);
    await reportRecoverJob.run(later(61));
    expect(await run(t.officer, asked.id)).toMatchObject({ state: 'failed', failure: 'timeout' });
  });

  it('removes files after 12 months and keeps the entry', async () => {
    const asked = must(await register(t.officer), 202);
    await build(asked.id);
    const months = (n: number) => jobContext(() => Date.now() + n * 30.5 * 86_400_000);
    await reportPurgeJob.run(months(11));
    expect((await run(t.officer, asked.id)).fileRemoved).toBe(false);
    await reportPurgeJob.run(months(12.2));
    expect(await run(t.officer, asked.id)).toMatchObject({ state: 'ready', fileRemoved: true });
    const gone = await content(t.officer, asked.id);
    expect(gone.status).toBe(410);
    expect(
      await count(
        "SELECT count(*) AS n FROM audit_log WHERE action = 'report.file_removed' AND entity_id = ?",
        asked.id,
      ),
    ).toBe(1);
  });
});

describe('My reports', () => {
  it('pages through one’s own runs, newest first', async () => {
    const { account, client } = await signedIn(t.target, 'hse_manager');
    const who: Person = { id: account.id, client };
    const made: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const asked = must(await register(who), 202);
      await build(asked.id);
      made.unshift(asked.id);
    }
    const page = async (query: string) =>
      must(await client.call<ReportRunPageDto>('GET', `/report-runs?${query}`));
    const first = await page('limit=2');
    expect(first.nextBefore).not.toBeNull();
    const second = await page(`limit=2&before=${first.nextBefore ?? ''}`);
    expect(second.nextBefore).toBeNull();
    expect([...first.items, ...second.items].map((item) => item.id)).toEqual(made);
  });

  it('works for a read-only company (O-345) and not for another company', async () => {
    const other = await team();
    const asked = must(await register(t.officer), 202);
    await build(asked.id);
    refused(await other.officer.client.call('GET', `/report-runs/${asked.id}`), 404);
    refused(await register(other.officer), 403);
    await makeReadOnly(other.target);
    const mine = must(
      await ask(other.officer, { reportKey: 'tests.register', from: today(), to: today() }),
      202,
    );
    await build(mine.id);
    expect((await content(other.officer, mine.id)).status).toBe(200);
  });
});
