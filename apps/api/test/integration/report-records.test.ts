import {
  type HazardTypeListDto,
  type InspectionCategoryDto,
  type InspectionDto,
  type PermitDto,
  type PermitTemplateOptionDto,
  type RiskAssessmentDto,
  type SafetyEventDto,
  type SafetySettingsDto,
  type TemplateDetailDto,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PNG } from '../support/files';
import { reportHelpers, wordsOf } from '../support/reports';
import { day, must, type Person, refused, type Team, teamHelpers } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
let t: Team;
let areaId: string;
const { team, sql } = teamHelpers(() => harness);
const { build, ask, run, recordPage, pages } = reportHelpers(() => harness);

const HOUR = 3_600_000;
const uuid = () => crypto.randomUUID();
const path = (rest: string) => `/projects/${t.projectId}/${rest}`;
const send = async <T>(who: Person, method: string, to: string, body: unknown, status = 200) =>
  must(await who.client.call<T>(method, path(to), { body }), status);

async function photo(who: Person, to: string, fields: Record<string, string>): Promise<void> {
  const form = new FormData();
  form.append('file', new File([PNG], 'photo.png', { type: 'image/png' }));
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  expect((await who.client.raw('POST', path(to), { body: form })).status).toBe(201);
}

const timeline = async (who: Person, to: string) =>
  JSON.stringify((await who.client.call('GET', path(to))).body.data);

beforeAll(async () => {
  harness = await startIntegrationEnv();
  t = await team();
  areaId = (await send<{ id: string }>(t.admin, 'POST', 'places', { level: 'area', name: 'Building A' }, 201)).id;
});
afterAll(async () => {
  await harness.dispose();
});

// ---- US-066 ------------------------------------------------------------------------------------

describe('US-066 the PDF of one inspection', () => {
  const [section, good, bad] = [uuid(), uuid(), uuid()];
  let inspection: InspectionDto;

  beforeAll(async () => {
    const client = t.admin.client;
    const [category] = must(await client.call<InspectionCategoryDto[]>('GET', '/inspection-categories'));
    const created = must(
      await client.call<TemplateDetailDto>('POST', '/inspection-templates', {
        body: { nameEn: 'Scaffold check', nameAr: 'فحص السقالات', categoryId: category?.id },
      }),
      201,
    );
    const content = {
      results: ['pass', 'fail', 'observation', 'not_applicable'],
      scoring: { method: 'percentage', passMark: 80 },
      needsApproval: true,
      areaRequired: false,
      sections: [
        {
          key: section,
          title: { en: 'Scaffold' },
          items: [
            { key: good, question: { en: 'Base plates in place' } },
            { key: bad, question: { en: 'Guardrails fitted', ar: 'الحواجز مركبة' } },
          ],
        },
      ],
    };
    must(
      await client.call('PUT', `/inspection-templates/${created.id}/draft`, {
        body: { content, expectedUpdatedAt: created.draft?.updatedAt },
      }),
    );
    const template = must(
      await client.call<TemplateDetailDto>('POST', `/inspection-templates/${created.id}/publish`),
    );
    inspection = await send(t.inspector, 'POST', 'inspections', { mode: 'start', templateVersionId: template.currentVersionId }, 201);
  });

  it('refuses a running inspection, and draws every item, photo and finding of a submitted one', async () => {
    const reportKey = 'inspections.record';
    refused(await ask(t.officer, { reportKey, recordId: inspection.id }), 409, 'REPORT_RECORD_DRAFT');

    const at = `inspections/${inspection.id}`;
    await send(t.inspector, 'PUT', `${at}/items/${good}`, { result: 'pass' });
    await send(t.inspector, 'PUT', `${at}/items/${bad}`, {
      result: 'fail',
      comment: 'Missing on level 3 </style><img src="https://example.com/x.png">',
      priority: 'high',
    });
    for (let i = 0; i < 5; i += 1) await photo(t.inspector, `${at}/files`, { itemKey: bad });
    await send(t.inspector, 'POST', `${at}/transitions`, { to: 'submit' });

    const { run: made, html } = await recordPage(t.officer, reportKey, inspection.id);
    const words = wordsOf(html);
    expect(made).toMatchObject({
      state: 'ready',
      recordReference: inspection.reference ?? `${t.projectCode}-INS-0001`,
      fileName: `${t.projectCode}-INS-0001.pdf`,
    });
    for (const text of ['Scaffold check, version 1', 'Submitted', 'Base plates in place', 'Guardrails fitted', 'Fail', 'High', 'Not approved yet', '50 %'])
      expect(words).toContain(text);
    // Four of the five photos, and a line about the fifth.
    expect(html.match(/<img src="data:image\/png/g)).toHaveLength(4);
    expect(words).toContain('1 left out');
    // A comment can't leave its cell or load anything.
    expect(html).not.toContain('<img src="https://');
    expect(html.match(/<\/style>/g)).toHaveLength(1);
    expect(await timeline(t.officer, `${at}/history`)).toContain('inspection.pdf_made');
    expect(await timeline(t.officer, 'timeline')).not.toContain('inspection.pdf_made');
  });

  it('speaks Arabic, and says when a photo can’t be read', async () => {
    const first = await harness.env.DB.prepare(
      'SELECT f.storage_key FROM inspection_file i JOIN file f ON f.id = i.file_id WHERE i.inspection_id = ? ORDER BY i.captured_at, i.id LIMIT 1',
    )
      .bind(inspection.id)
      .first<{ storage_key: string }>();
    await harness.env.FILES.delete(first?.storage_key ?? '');
    const { html } = await recordPage(t.officer, 'inspections.record', inspection.id, 'ar');
    expect(html).toContain('<html lang="ar" dir="rtl">');
    const words = wordsOf(html);
    for (const text of ['فحص السقالات، الإصدار 1', 'الحواجز مركبة', 'غير مطابق', 'الصورة غير متاحة'])
      expect(words).toContain(text);
  });

  it('needs the report permission and the inspection itself', async () => {
    const body = { reportKey: 'inspections.record', recordId: inspection.id };
    refused(await ask(t.inspector, body), 403);
    refused(await ask(t.worker, body), 404);
    const other = await team();
    refused(await ask(other.officer, body), 404);
    refused(await ask(t.officer, { reportKey: 'inspections.record' }), 422);
    refused(await ask(t.officer, { ...body, format: 'xlsx' }), 422);
  });

  it('is an inspection that was cancelled after its start: the word on every page', async () => {
    await sql('UPDATE inspection SET cancelled_at = ?, cancel_reason = ? WHERE id = ?', Date.now(), 'Area closed', inspection.id);
    const { html } = await recordPage(t.officer, 'inspections.record', inspection.id);
    expect(html).toContain('@top-center{content:"Cancelled"');
    expect(wordsOf(html)).toContain('Area closed');
  });
});

// ---- US-067 ------------------------------------------------------------------------------------

describe('US-067 the PDF of one permit', () => {
  async function assessment(): Promise<RiskAssessmentDto> {
    const types = must(
      await t.admin.client.call<HazardTypeListDto>('GET', '/risk-assessment-settings/hazard-types'),
    );
    const made = await send<RiskAssessmentDto>(t.officer, 'POST', 'risk-assessments', { kind: 'jsa', title: 'Hot work on handrails', scope: 'Welding handrail brackets on level 3.' }, 201);
    const hazard = {
      id: uuid(),
      hazardTypeId: types.items[0]?.id,
      description: 'Sparks ignite materials below',
      personsAtRisk: ['workers'],
      initial: { likelihood: 3, consequence: 4 },
      residual: { likelihood: 1, consequence: 3 },
      controls: [{ id: uuid(), level: 'engineering', description: 'Fire blankets', status: 'existing' }],
    };
    const saved = await send<RiskAssessmentDto>(t.officer, 'PUT', `risk-assessments/${made.id}/worksheet`, { version: made.version, steps: [{ id: uuid(), title: 'Weld', hazards: [hazard] }] });
    const sent = await send<RiskAssessmentDto>(t.officer, 'POST', `risk-assessments/${made.id}/transitions`, { to: 'submit', version: saved.version });
    return send(t.pm, 'POST', `risk-assessments/${made.id}/transitions`, { to: 'approve', version: sent.version, reviewDueOn: day(300) });
  }

  it('refuses a pending permit; prints checks, conditions and a stop on every page', async () => {
    const reportKey = 'permits.record';
    const options = await send<PermitTemplateOptionDto[]>(t.supervisor, 'GET', 'permit-templates', undefined);
    const templateId = options.find((o) => o.name.en === 'Hot Work')?.id;
    const ra = await assessment();
    let p = await send<PermitDto>(t.supervisor, 'POST', 'permits', { templateId }, 201);
    const at = `permits/${p.id}`;
    const put = async (method: string, rest: string, body: object) => {
      p = await send(t.supervisor, method, `${at}${rest}`, { version: p.version, ...body });
    };
    const startsAt = Date.now() + 5 * 60_000;
    await put('PATCH', '', {
      description: 'Welding of handrail brackets, level 3',
      place: { areaId },
      startsAt,
      endsAt: startsAt + 8 * HOUR,
      fieldValues: { hot_work_type: 'welding' },
    });
    await put('PUT', '/crew', { crew: [{ name: 'Ali Hassan', company: 'Steel Co' }, { name: 'Omar Saleh' }] });
    await put('PUT', '/risk-assessments', { revisionIds: [ra.id] });
    await put('PUT', '/checks/request', { answers: [{ key: 'hw_fire_watch', note: 'Ali Hassan' }] });
    const step = async (who: Person, body: object) => {
      p = await send(who, 'POST', `${at}/transitions`, { version: p.version, ...body });
    };
    await step(t.supervisor, { to: 'submit' });
    refused(await ask(t.officer, { reportKey, recordId: p.id }), 409, 'REPORT_RECORD_DRAFT');
    await step(t.officer, { to: 'approve_step', step: 0 });
    await step(t.pm, { to: 'approve_step', step: 1, conditions: ['Fire watch until 16:30'] });
    await step(t.supervisor, {
      to: 'activate',
      answers: [
        ...['hw_combustibles', 'hw_extinguisher', 'hw_fire_watch_present', 'hw_screens'].map((key) => ({ key, answer: 'yes' })),
        { key: 'hw_lel', reading: 0 },
      ],
      conditionsConfirmed: p.conditions.map((c) => c.id),
      crewBriefed: true,
    });
    // The status in the app's words, not the stored one ("active").
    expect(wordsOf((await recordPage(t.officer, reportKey, p.id)).html)).toContain('In force');
    await step(t.officer, { to: 'suspend', reason: 'Gas alarm in Zone B' });

    const { run: made, html } = await recordPage(t.officer, reportKey, p.id);
    const words = wordsOf(html);
    expect(made.fileName).toBe(`${p.reference}.pdf`);
    for (const text of ['Building A', 'Ali Hassan', 'Steel Co', ra.reference, 'Fire watch until 16:30', 'Checks before work started', 'Gas alarm in Zone B', 'Suspended'])
      expect(words).toContain(text);
    expect(html).toMatch(/@top-center\{content:"Suspended: work stopped · Copy made on .+ Check the current status in the app\."/);
    refused(await ask(t.worker, { reportKey, recordId: p.id }), 403);
  });
});

// ---- US-068 ------------------------------------------------------------------------------------

describe('US-068 the PDF of one safety event', () => {
  it('needs a review, and never holds a person, an injury, a witness or a sensitive file', async () => {
    const reportKey = 'safety_events.record';
    const settings = must(
      await t.officer.client.call<SafetySettingsDto>('GET', '/safety-event-settings'),
    );
    const event = await send<SafetyEventDto>(
      t.officer,
      'POST',
      'safety-events',
      {
        typeId: settings.types.find((type) => type.nameEn === 'Unsafe Condition')?.id,
        title: 'Missing edge protection, level 3',
        description: 'The east side of the slab has no edge protection.',
        occurredAt: Date.now() - HOUR,
        reportedSeverity: 'high',
        immediateAction: 'Area closed with a barrier',
        witnesses: [{ name: 'Khalid Saeed', contact: '0500000000' }],
      },
      201,
    );
    const at = `safety-events/${event.id}`;
    await photo(t.officer, `${at}/files`, { category: 'evidence' });
    refused(await ask(t.officer, { reportKey, recordId: event.id }), 409, 'REPORT_RECORD_DRAFT');
    await send(t.manager, 'POST', `${at}/classify`, {
      categoryIds: [settings.lists.category[0]?.id],
      severity: 'high',
      risk: { likelihood: 4, consequence: 4 },
    });
    // An injured person and a medical file, as the module stores them.
    const now = Date.now();
    const row = {
      id: uuid(),
      company_id: t.target.id,
      event_id: event.id,
      role: 'injured',
      name: 'Imran Injured',
      created_at: now,
      created_by: t.officer.id,
      updated_at: now,
    };
    await insert('safety_event_person', row);
    await sql(
      `INSERT INTO safety_event_file (id, company_id, event_id, file_id, sensitive, captured_at, created_at, created_by)
       SELECT ?, company_id, event_id, file_id, 1, captured_at, created_at, created_by FROM safety_event_file WHERE event_id = ? LIMIT 1`,
      uuid(),
      event.id,
    );

    for (const language of ['en', 'ar'] as const) {
      const { run: made, html } = await recordPage(t.officer, reportKey, event.id, language);
      expect(made).toMatchObject({ state: 'ready', fileName: `${event.reference ?? ''}.pdf` });
      for (const secret of ['Khalid', '0500000000', 'Imran']) expect(html).not.toContain(secret);
      expect(html.match(/<img src="data:/g)).toHaveLength(1);
      expect(wordsOf(html)).toContain(
        language === 'en' ? 'People and medical details are left out.' : 'لا يتضمن التقرير بيانات الأشخاص',
      );
    }
    expect(wordsOf(pages.at(-2) ?? '')).toContain('Area closed with a barrier');
    expect(await timeline(t.officer, `${at}/history`)).toContain('safety_event.pdf_made');

    // The access of this moment counts, not that of the request.
    const queued = must(await ask(t.officer, { reportKey, recordId: event.id }), 202);
    await sql('UPDATE safety_event SET severity = NULL WHERE id = ?', event.id);
    await build(queued.id);
    expect(await run(t.officer, queued.id)).toMatchObject({
      state: 'failed',
      failure: 'record_unavailable',
    });
  });
});

/** One row with the other required columns filled in. */
async function insert(table: string, values: Record<string, unknown>): Promise<void> {
  const info = await harness.env.DB.prepare(`PRAGMA table_info(${table})`).all<{
    name: string;
    type: string;
    notnull: number;
    dflt_value: string | null;
  }>();
  const row: Record<string, unknown> = {};
  for (const c of info.results)
    if (c.notnull === 1 && c.dflt_value === null) row[c.name] = c.type.toLowerCase() === 'integer' ? 0 : '';
  Object.assign(row, values);
  await sql(
    `INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`,
    ...Object.values(row),
  );
}
