import {
  type ActionDto,
  addIsoDays,
  type EquipmentDto,
  type EquipmentEvidenceDto,
  type EquipmentInspectionDto,
  equipmentNextDue,
  type EquipmentOptionsDto,
  type EquipmentPackDto,
  type EquipmentPageDto,
  type EquipmentSettingsDto,
  type EquipmentSummaryDto,
  type InspectionDto,
  type NotificationPageDto,
  type TemplateDetailDto,
  type TimelinePageDto,
  zonedIsoDate,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadConfig } from '../../src/config/config';
import { Logger } from '../../src/core/logging/logger';
import { createDatabase } from '../../src/database/client';
import { equipmentDueJob } from '../../src/modules/equipment';
import type { JobContext } from '../../src/platform/jobs';
import type { TestClient } from '../support/http';
import { projectHelpers } from '../support/projects';
import type { SeededCompany } from '../support/seed';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { company, signedIn, createProject, giveProjectRole, makeReadOnly } = projectHelpers(
  () => harness,
);

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
]);
const DAY_MS = 24 * 60 * 60 * 1000;
const today = () => zonedIsoDate(Date.now(), 'Asia/Riyadh');
const day = (offset: number) => addIsoDays(today(), offset);

interface Person {
  id: string;
  client: TestClient;
}

interface Team {
  target: SeededCompany;
  projectId: string;
  projectCode: string;
  admin: TestClient;
  manager: Person;
  officer: Person;
  inspector: Person;
  engineer: Person;
  worker: Person;
  options: EquipmentOptionsDto;
}

async function team(): Promise<Team> {
  const target = await company();
  const { client: admin } = await signedIn(target, 'company_administrator');
  const project = await createProject(admin);
  const member = async (role: 'safety_officer' | 'inspector' | 'site_engineer' | 'worker') => {
    const { account, client } = await signedIn(target, role);
    await giveProjectRole(account.id, target, project.id, role);
    return { id: account.id, client };
  };
  const { account: hm, client: manager } = await signedIn(target, 'hse_manager');
  const options = await admin.call<EquipmentOptionsDto>(
    'GET',
    `/projects/${project.id}/equipment/options`,
  );
  expect(options.status, JSON.stringify(options.body.error)).toBe(200);
  return {
    target,
    projectId: project.id,
    projectCode: project.code,
    admin,
    manager: { id: hm.id, client: manager },
    officer: await member('safety_officer'),
    inspector: await member('inspector'),
    engineer: await member('site_engineer'),
    worker: await member('worker'),
    options: options.body.data,
  };
}

const base = (t: Team, projectId = t.projectId) => `/projects/${projectId}/equipment`;
const categoryOf = (t: Team, nameEn: string) => {
  const found = t.options.categories.find((c) => c.nameEn?.toLowerCase().includes(nameEn));
  if (!found)
    throw new Error(`no category ${nameEn}: ${t.options.categories.map((c) => c.nameEn).join()}`);
  return found;
};
const templateOf = (t: Team, nameEn: string) => {
  const found = t.options.templates.find((c) => c.nameEn === nameEn);
  if (!found) throw new Error(`no template ${nameEn}`);
  return found;
};

let serial = 0;
async function register(t: Team, overrides: Record<string, unknown> = {}): Promise<EquipmentDto> {
  serial += 1;
  const tool = templateOf(t, 'Portable power tool inspection');
  const result = await t.officer.client.call<EquipmentDto>('POST', base(t), {
    body: {
      code: `EQ-${String(serial)}`,
      name: 'Angle grinder',
      categoryId: categoryOf(t, 'tool').id,
      fromOn: today(),
      schedules: [
        {
          templateId: tool.id,
          unit: 'day',
          count: 30,
          noticeDays: 7,
          firstDueOn: today(),
        },
      ],
      ...overrides,
    },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(201);
  return result.body.data;
}

async function detail(
  t: Team,
  id: string,
  who: { client: TestClient } = t.officer,
): Promise<EquipmentDto> {
  const result = await who.client.call<EquipmentDto>('GET', `${base(t)}/${id}`);
  expect(result.status, JSON.stringify(result.body.error)).toBe(200);
  return result.body.data;
}

/** Starts an inspection of the item, answers it and submits it. */
async function inspect(
  t: Team,
  equipmentId: string,
  outcome: 'safe' | 'unsafe' | 'findings',
  options: { who?: Person; template?: string; submit?: boolean } = {},
): Promise<InspectionDto> {
  const who = options.who ?? t.inspector;
  const template = templateOf(t, options.template ?? 'Portable power tool inspection');
  const inspections = `/projects/${t.projectId}/inspections`;
  const started = await who.client.call<InspectionDto>('POST', inspections, {
    body: {
      mode: 'start',
      templateVersionId: template.versionId,
      subject: { module: 'equipment', id: equipmentId },
    },
  });
  expect(started.status, JSON.stringify(started.body.error)).toBe(201);
  const id = started.body.data.id;
  if (options.submit === false) return started.body.data;
  const full = await who.client.call<TemplateDetailDto>(
    'GET',
    `/inspection-templates/${template.id}`,
  );
  const items = (full.body.data.current?.content.sections ?? []).flatMap((s) => s.items);
  expect(items.length).toBeGreaterThan(0);
  const failing =
    outcome === 'safe'
      ? undefined
      : items.find((i) => (i.critical ?? false) === (outcome === 'unsafe'))?.key;
  for (const item of items) {
    const fail = item.key === failing;
    const saved = await who.client.call('PUT', `${inspections}/${id}/items/${item.key}`, {
      body: fail
        ? {
            result: 'fail',
            comment: 'Broken and dangerous',
            priority: 'high',
            assignedTo: t.engineer.id,
          }
        : { result: 'pass' },
    });
    expect(saved.status, JSON.stringify(saved.body.error)).toBe(200);
    if (fail) {
      const form = new FormData();
      form.append('file', new File([PNG], 'photo.png', { type: 'image/png' }));
      form.append('itemKey', item.key);
      expect(
        (
          await who.client.raw('POST', `${inspections}/${id}/files`, {
            body: form,
          })
        ).status,
      ).toBe(201);
    }
  }
  const submitted = await who.client.call<InspectionDto>(
    'POST',
    `${inspections}/${id}/transitions`,
    {
      body: { to: 'submit' },
    },
  );
  expect(submitted.status, JSON.stringify(submitted.body.error)).toBe(200);
  return submitted.body.data;
}

const review = (
  t: Team,
  id: string,
  body: Record<string, unknown>,
  who: { client: TestClient } = t.officer,
) =>
  who.client.call<InspectionDto>('POST', `/projects/${t.projectId}/inspections/${id}/transitions`, {
    body,
  });

async function count(sql: string, ...values: unknown[]): Promise<number> {
  const row = await harness.env.DB.prepare(sql)
    .bind(...values)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

const run = (sql: string, ...values: unknown[]) =>
  harness.env.DB.prepare(sql)
    .bind(...values)
    .run();

function jobContext(clock: () => number = Date.now): JobContext {
  return {
    db: createDatabase(harness.env.DB),
    env: harness.env,
    config: loadConfig(harness.env),
    logger: new Logger('error'),
    clock,
    runId: 'test-run',
  };
}

async function notices(who: { client: TestClient }, type: string) {
  const page = await who.client.call<NotificationPageDto>('GET', '/notifications');
  return page.body.data.items.filter((n) => n.type === type);
}

async function reportUnsafe(t: Team, id: string, who: Person = t.worker): Promise<string> {
  const result = await who.client.call<{ id: string }>('POST', `${base(t)}/${id}/report-unsafe`, {
    body: { description: 'The guard is cracked' },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(201);
  return result.body.data.id;
}

async function maintain(t: Team, id: string, who: Person = t.officer): Promise<string> {
  const result = await who.client.call<{ id: string }>('POST', `${base(t)}/${id}/maintenance`, {
    body: {
      kind: 'repair',
      doneOn: today(),
      description: 'Guard replaced',
      doneBy: 'Tool shop',
    },
  });
  expect(result.status, JSON.stringify(result.body.error)).toBe(201);
  return result.body.data.id;
}

describe('US-095 register and assign', () => {
  it('seeds categories and templates once and manages categories', async () => {
    const t = await team();
    expect(
      t.options.templates.filter((x) => x.nameEn?.includes('inspection') ?? false).length,
    ).toBeGreaterThanOrEqual(3);
    await Promise.all([
      t.admin.call('GET', '/equipment-settings/categories'),
      t.manager.client.call('GET', '/equipment-settings/categories'),
    ]);
    const settings = await t.admin.call<EquipmentSettingsDto>(
      'GET',
      '/equipment-settings/categories',
    );
    expect(settings.body.data.categories).toHaveLength(t.options.categories.length);
    const created = await t.admin.call<{ id: string }>('POST', '/equipment-settings/categories', {
      body: {
        nameEn: 'Concrete pumps',
        requiredCertificates: ['third_party'],
      },
    });
    expect(created.status, JSON.stringify(created.body.error)).toBe(201);
    const retired = await t.admin.call(
      'POST',
      `/equipment-settings/categories/${created.body.data.id}/retire`,
    );
    expect(retired.status).toBe(200);
    const refused = await t.officer.client.call('POST', base(t), {
      body: {
        code: 'CP-01',
        name: 'Pump',
        categoryId: created.body.data.id,
        fromOn: today(),
      },
    });
    expect(refused.body.error?.code).toBe('EQUIPMENT_CATEGORY_INACTIVE');
    expect((await t.officer.client.call('GET', '/equipment-settings/categories')).status).toBe(403);
  });

  it('registers with a unique code, category schedules and an assignment', async () => {
    const t = await team();
    const item = await register(t, { code: 'cr-07', serial: 'SN 100' });
    expect(item).toMatchObject({
      code: 'cr-07',
      availability: 'available',
      assignment: { fromOn: today(), toOn: null },
    });
    expect(item.schedules).toHaveLength(1);
    expect(item.warnings).toContain('never_inspected');
    const same = await t.officer.client.call('POST', base(t), {
      body: {
        code: 'CR-07',
        name: 'Crane',
        categoryId: item.category.id,
        fromOn: today(),
      },
    });
    expect(same.status).toBe(409);
    expect(same.body.error?.code).toBe('EQUIPMENT_CODE_TAKEN');
    const twin = await register(t, { serial: 'sn 100', schedules: undefined });
    expect(twin.serialAlsoOn).toBe('cr-07');
    for (const fromOn of [day(1), day(-31)]) {
      const bad = await t.officer.client.call('POST', base(t), {
        body: {
          code: 'X-1',
          name: 'Crane',
          categoryId: item.category.id,
          fromOn,
        },
      });
      expect(bad.status).toBe(422);
    }
    expect(
      (
        await t.worker.client.call('POST', base(t), {
          body: {
            code: 'X-2',
            name: 'Crane',
            categoryId: item.category.id,
            fromOn: today(),
          },
        })
      ).status,
    ).toBe(403);
  });

  it('edits with a version, and shares one item between projects by its exact code', async () => {
    const t = await team();
    const item = await register(t);
    const body = {
      code: item.code,
      name: 'Grinder 230 mm',
      categoryId: item.category.id,
      ownership: 'owned',
      version: item.version,
    };
    const edited = await t.officer.client.call<EquipmentDto>('PATCH', `${base(t)}/${item.id}`, {
      body,
    });
    expect(edited.body.data.name).toBe('Grinder 230 mm');
    expect(
      (
        await t.officer.client.call('PATCH', `${base(t)}/${item.id}`, {
          body: { ...body, name: 'Other' },
        })
      ).status,
    ).toBe(409);

    const second = await createProject(t.admin);
    const { account, client } = await signedIn(t.target, 'safety_officer');
    await giveProjectRole(account.id, t.target, second.id, 'safety_officer');
    // Not assigned there yet, so the item itself doesn't exist for this officer.
    expect((await client.call('GET', `${base(t, second.id)}/${item.id}`)).status).toBe(404);
    const found = await client.call<EquipmentSummaryDto>(
      'GET',
      `${base(t, second.id)}/lookup?code=${item.code.toLowerCase()}`,
    );
    expect(found.body.data).toMatchObject({ id: item.id, projects: [] });
    const assign = () =>
      client.call<EquipmentDto>('POST', `${base(t, second.id)}/assign`, {
        body: { code: item.code, fromOn: today() },
      });
    expect((await assign()).status).toBe(201);
    expect((await assign()).body.error?.code).toBe('EQUIPMENT_ALREADY_ASSIGNED');
    const list = await client.call<EquipmentPageDto>('GET', base(t, second.id));
    expect(list.body.data.items.map((i) => i.id)).toEqual([item.id]);

    // Another company never sees it.
    const other = await team();
    expect((await other.admin.call('GET', `/equipment/${item.id}`)).status).toBe(404);
    expect(
      (await other.officer.client.call('GET', `${base(other)}/lookup?code=${item.code}`)).status,
    ).toBe(404);

    const ended = await client.call('POST', `${base(t, second.id)}/${item.id}/end-assignment`, {
      body: { toOn: today() },
    });
    expect(ended.status).toBe(204);
  });

  it('retires and reactivates, refused while an inspection is open', async () => {
    const t = await team();
    const item = await register(t, {
      schedules: [
        {
          templateId: templateOf(t, 'Portable power tool inspection').id,
          unit: 'day',
          count: 30,
          noticeDays: 7,
          firstDueOn: day(20),
        },
      ],
    });
    const open = await inspect(t, item.id, 'safe', { submit: false });
    const retire = async () => {
      const { version } = await detail(t, item.id, { client: t.admin });
      return t.admin.call<EquipmentDto>('POST', `/equipment/${item.id}/retire`, {
        body: { version, reason: 'sold' },
      });
    };
    expect((await retire()).body.error?.code).toBe('EQUIPMENT_IN_USE');
    await run(
      "UPDATE inspection SET cancelled_at = 1, cancelled_by = inspector_id, cancel_reason = 'test' WHERE id = ?",
      open.id,
    );
    const retired = await retire();
    expect(retired.status, JSON.stringify(retired.body.error)).toBe(200);
    expect(retired.body.data).toMatchObject({
      availability: 'retired',
      projects: [],
    });
    expect((await t.officer.client.call<EquipmentPageDto>('GET', base(t))).body.data.total).toBe(0);
    const again = await t.officer.client.call('POST', `${base(t)}/assign`, {
      body: { code: item.code, fromOn: today() },
    });
    expect(again.body.error?.code).toBe('EQUIPMENT_RETIRED');
    const back = await t.admin.call<EquipmentDto>('POST', `/equipment/${item.id}/reactivate`, {
      body: { version: retired.body.data.version },
    });
    expect(back.body.data.availability).toBe('available');
    expect(back.body.data.schedules[0]?.nextDueOn).toBe(today());
  });
});

describe('US-096 / Doc 25: a failed critical item takes equipment out of service', () => {
  it('blocks on submit, before any review, and stores the hold with the inspection', async () => {
    const t = await team();
    const item = await register(t);
    const failed = await inspect(t, item.id, 'unsafe');
    expect(failed.subject).toMatchObject({
      module: 'equipment',
      label: `${item.code} · ${item.name}`,
    });
    const dto = await detail(t, item.id);
    expect(dto.availability).toBe('unavailable');
    expect(dto.holds).toHaveLength(1);
    expect(dto.holds[0]).toMatchObject({
      kind: 'failed_inspection',
      closedAt: null,
      inspection: { reference: failed.reference },
    });
    // The due date doesn't move on a failed inspection.
    expect(dto.schedules[0]).toMatchObject({
      lastDoneOn: null,
      nextDueOn: today(),
    });
    expect(await notices(t.officer, 'equipment.unavailable')).toHaveLength(1);
    const counts = await t.officer.client.call<{ unavailable: number }>('GET', `${base(t)}/counts`);
    expect(counts.body.data.unavailable).toBe(1);
    expect(
      (await t.officer.client.call<EquipmentPageDto>('GET', `${base(t)}?filter=unavailable`)).body
        .data.total,
    ).toBe(1);
  });

  it('a non-critical fail is safe with findings and keeps the item available', async () => {
    const t = await team();
    const item = await register(t);
    const done = await inspect(t, item.id, 'findings');
    expect((await detail(t, item.id)).availability).toBe('available');
    const list = await t.officer.client.call<EquipmentInspectionDto[]>(
      'GET',
      `${base(t)}/${item.id}/inspections`,
    );
    expect(list.body.data[0]).toMatchObject({
      id: done.id,
      verdict: 'safe_with_findings',
    });
  });

  it('refuses equipment that is not on the project, unknown or retired', async () => {
    const t = await team();
    const item = await register(t, { fromOn: day(-10) });
    const template = templateOf(t, 'Portable power tool inspection');
    const start = (id: string) =>
      t.inspector.client.call('POST', `/projects/${t.projectId}/inspections`, {
        body: {
          mode: 'start',
          templateVersionId: template.versionId,
          subject: { module: 'equipment', id },
        },
      });
    expect((await start(crypto.randomUUID())).status).toBe(422);
    await run('UPDATE equipment_assignment SET to_on = ? WHERE equipment_id = ?', day(-2), item.id);
    expect((await start(item.id)).body.error?.code).toBe('EQUIPMENT_NOT_ON_PROJECT');
    // T-138: work captured offline is still taken within seven days.
    const id = crypto.randomUUID();
    const late = await t.inspector.client.raw('POST', `/projects/${t.projectId}/inspections`, {
      body: JSON.stringify({
        mode: 'start',
        id,
        templateVersionId: template.versionId,
        subject: { module: 'equipment', id: item.id },
      }),
      headers: {
        'content-type': 'application/json',
        'Idempotency-Key': crypto.randomUUID(),
        'X-Captured-At': new Date(Date.now() - DAY_MS).toISOString(),
        'X-Device-Id': 'device-test-0001',
      },
    });
    expect(late.status, await late.clone().text()).toBe(201);
  });
});

describe('US-097 / Doc 25: inspections move the due date', () => {
  it('an approved inspection completes the schedule; an older one never moves it back', async () => {
    const t = await team();
    const item = await register(t);
    await inspect(t, item.id, 'safe');
    const [schedule] = (await detail(t, item.id)).schedules;
    expect(schedule).toMatchObject({
      lastDoneOn: today(),
      nextDueOn: equipmentNextDue(today(), 'day', 30),
      state: 'ok',
    });
    const before = await count(
      "SELECT count(*) AS n FROM audit_log WHERE entity_id = ? AND action = 'equipment.inspection_completed'",
      item.id,
    );
    expect(before).toBe(1);
    await run(
      'UPDATE equipment_schedule SET last_done_on = ?, next_due_on = ? WHERE equipment_id = ?',
      day(3),
      day(33),
      item.id,
    );
    await inspect(t, item.id, 'safe');
    expect((await detail(t, item.id)).schedules[0]).toMatchObject({
      lastDoneOn: day(3),
      nextDueOn: day(33),
    });
  });

  it('adds, changes and stops schedules, and warns without blocking when overdue', async () => {
    const t = await team();
    const item = await register(t);
    const lifting = templateOf(t, 'Lifting equipment inspection');
    const body = {
      templateId: lifting.id,
      unit: 'month',
      count: 3,
      noticeDays: 7,
      firstDueOn: day(5),
    };
    const added = await t.officer.client.call<EquipmentDto>(
      'POST',
      `${base(t)}/${item.id}/schedules`,
      { body },
    );
    expect(added.status, JSON.stringify(added.body.error)).toBe(201);
    expect(
      (
        await t.officer.client.call('POST', `${base(t)}/${item.id}/schedules`, {
          body,
        })
      ).body.error?.code,
    ).toBe('EQUIPMENT_SCHEDULE_EXISTS');
    const row = added.body.data.schedules.find((s) => s.templateId === lifting.id);
    const change = {
      unit: 'month',
      count: 6,
      noticeDays: 14,
      version: row?.version,
    };
    const changed = await t.officer.client.call<EquipmentDto>(
      'PATCH',
      `${base(t)}/${item.id}/schedules/${row?.id ?? ''}`,
      { body: change },
    );
    expect(changed.body.data.schedules.find((s) => s.id === row?.id)).toMatchObject({
      count: 6,
      nextDueOn: day(5),
    });
    expect(
      (
        await t.officer.client.call('PATCH', `${base(t)}/${item.id}/schedules/${row?.id ?? ''}`, {
          body: change,
        })
      ).status,
    ).toBe(409);
    const stopped = await t.officer.client.call<EquipmentDto>(
      'POST',
      `${base(t)}/${item.id}/schedules/${row?.id ?? ''}/stop`,
    );
    expect(stopped.body.data.schedules).toHaveLength(1);
    await run(
      'UPDATE equipment_schedule SET next_due_on = ? WHERE equipment_id = ? AND active = 1',
      day(-1),
      item.id,
    );
    const overdue = await detail(t, item.id);
    expect(overdue.warnings[0]).toBe('inspection_overdue');
    expect(overdue.availability).toBe('available');
  });
});

describe('US-099 certificates', () => {
  it('adds, renews once and voids; missing and expired ones only warn', async () => {
    const t = await team();
    const category = t.options.categories.find((c) => c.requiredCertificates.length > 0);
    if (!category) throw new Error('no category with certificates');
    const item = await register(t, { categoryId: category.id });
    expect(item.warnings).toContain('certificate_missing');
    expect(item.missingCertificates).toEqual(category.requiredCertificates);
    const [type] = category.requiredCertificates;
    const body = {
      type,
      issuer: 'Inspection House',
      issuedOn: day(-400),
      expiresOn: day(-10),
    };
    const url = `${base(t)}/${item.id}/certificates`;
    const added = await t.officer.client.call<{ id: string }>('POST', url, {
      body,
    });
    expect(added.status, JSON.stringify(added.body.error)).toBe(201);
    const expired = await detail(t, item.id);
    expect(expired.warnings).toContain('certificate_expired');
    expect(expired.availability).toBe('available');
    const form = new FormData();
    form.append('file', new File([PNG], 'certificate.png', { type: 'image/png' }));
    expect(
      (await t.officer.client.raw('POST', `${url}/${added.body.data.id}/file`, { body: form }))
        .status,
    ).toBe(201);

    const renewal = { ...body, issuedOn: day(-1), expiresOn: day(364) };
    const both = await Promise.all(
      [1, 2].map(() =>
        t.officer.client.call<{ id: string }>('POST', `${url}/${added.body.data.id}/renew`, {
          body: renewal,
        }),
      ),
    );
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const renewed = await detail(t, item.id);
    expect(renewed.warnings).not.toContain('certificate_expired');
    expect(renewed.certificates.filter((c) => c.current)).toHaveLength(1);
    const current = renewed.certificates.find((c) => c.current);
    const voided = await t.officer.client.call<EquipmentDto>(
      'POST',
      `${url}/${current?.id ?? ''}/void`,
      { body: { reason: 'Wrong machine' } },
    );
    expect(voided.body.data.warnings).toContain('certificate_missing');
    expect(
      (
        await t.officer.client.call('POST', `${url}/${current?.id ?? ''}/void`, {
          body: { reason: 'Wrong machine' },
        })
      ).body.error?.code,
    ).toBe('EQUIPMENT_CERTIFICATE_CLOSED');
  });
});

describe('US-100 / Doc 25: back in service only with evidence, by a second person', () => {
  it('a failed inspection needs a later approved one on the same template', async () => {
    const t = await team();
    const item = await register(t);
    await inspect(t, item.id, 'unsafe');
    const [hold] = (await detail(t, item.id)).holds;
    const url = `${base(t)}/${item.id}/holds/${hold?.id ?? ''}`;
    const maintenance = await maintain(t, item.id);
    const release = (who: Person, evidence: Record<string, unknown>) =>
      who.client.call<EquipmentDto>('POST', `${url}/release`, {
        body: { version: hold?.version, note: 'Checked and safe', evidence },
      });
    const wrong = await release(t.manager, {
      kind: 'maintenance',
      id: maintenance,
    });
    expect(wrong.status).toBe(422);
    expect(wrong.body.error?.code).toBe('EQUIPMENT_EVIDENCE_REQUIRED');
    expect((await release(t.manager, { kind: 'mistake' })).body.error?.code).toBe(
      'EQUIPMENT_EVIDENCE_REQUIRED',
    );

    const safe = await inspect(t, item.id, 'safe', { who: t.officer });
    expect(safe.status === 'approved' || safe.status === 'closed').toBe(true);
    // A new safe inspection alone doesn't return it: someone decides (O-276).
    expect((await detail(t, item.id)).availability).toBe('unavailable');
    const evidence = await t.manager.client.call<EquipmentEvidenceDto>('GET', `${url}/evidence`);
    expect(evidence.body.data.inspections.map((i) => i.id)).toEqual([safe.id]);
    expect((await release(t.officer, { kind: 'inspection', id: safe.id })).body.error?.code).toBe(
      'EQUIPMENT_SELF_RELEASE',
    );
    expect((await release(t.worker, { kind: 'inspection', id: safe.id })).status).toBe(403);
    const done = await release(t.manager, { kind: 'inspection', id: safe.id });
    expect(done.status, JSON.stringify(done.body.error)).toBe(200);
    expect(done.body.data.availability).toBe('available');
    expect((await release(t.manager, { kind: 'inspection', id: safe.id })).body.error?.code).toBe(
      'EQUIPMENT_HOLD_CLOSED',
    );
    expect(await notices(t.officer, 'equipment.released')).toHaveLength(1);
  });

  it('a report opens a hold; maintenance or "by mistake" from someone else releases it', async () => {
    const t = await team();
    const item = await register(t);
    const holdId = await reportUnsafe(t, item.id);
    expect((await detail(t, item.id)).availability).toBe('unavailable');
    const form = () => {
      const f = new FormData();
      f.append('file', new File([PNG], 'photo.png', { type: 'image/png' }));
      return f;
    };
    expect(
      (
        await t.worker.client.raw('POST', `${base(t)}/${item.id}/holds/${holdId}/files`, {
          body: form(),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await t.engineer.client.raw('POST', `${base(t)}/${item.id}/holds/${holdId}/files`, {
          body: form(),
        })
      ).status,
    ).toBe(403);

    const record = await maintain(t, item.id);
    const release = (id: string, who: Person, evidence: Record<string, unknown>) =>
      who.client.call<EquipmentDto>('POST', `${base(t)}/${item.id}/holds/${id}/release`, {
        body: { version: 1, note: 'Repaired and tested', evidence },
      });
    expect(
      (await release(holdId, t.officer, { kind: 'maintenance', id: record })).body.error?.code,
    ).toBe('EQUIPMENT_SELF_RELEASE');
    expect(
      (await release(holdId, t.manager, { kind: 'maintenance', id: record })).body.data
        .availability,
    ).toBe('available');
    // The reporter is told too.
    expect(await notices(t.worker, 'equipment.released')).toHaveLength(1);
    const voided = await t.officer.client.call(
      'POST',
      `${base(t)}/${item.id}/maintenance/${record}/void`,
      { body: { reason: 'Entered twice' } },
    );
    expect(voided.body.error?.code).toBe('EQUIPMENT_IN_USE');

    const own = await reportUnsafe(t, item.id, t.officer);
    const other = await reportUnsafe(t, item.id);
    expect((await release(own, t.officer, { kind: 'mistake' })).body.error?.code).toBe(
      'EQUIPMENT_SELF_RELEASE',
    );
    expect((await release(own, t.manager, { kind: 'mistake' })).body.data.availability).toBe(
      'unavailable',
    );
    expect((await release(other, t.manager, { kind: 'mistake' })).body.data.availability).toBe(
      'available',
    );
  });

  it('raises a corrective action from a hold', async () => {
    const t = await team();
    const item = await register(t);
    const holdId = await reportUnsafe(t, item.id);
    const raised = await t.officer.client.call<EquipmentDto>(
      'POST',
      `${base(t)}/${item.id}/holds/${holdId}/actions`,
      {
        body: {
          title: 'Replace the guard',
          ownerId: t.engineer.id,
          dueOn: day(3),
        },
      },
    );
    expect(raised.status, JSON.stringify(raised.body.error)).toBe(201);
    const [action] = raised.body.data.holds[0]?.actions ?? [];
    expect(action).toBeDefined();
    const dto = await t.officer.client.call<ActionDto>(
      'GET',
      `/projects/${t.projectId}/actions/${action?.id ?? ''}`,
    );
    expect(dto.body.data.source).toMatchObject({
      label: `${item.code} · ${item.name} · Reported unsafe`,
    });
  });
});

describe('US-096 review', () => {
  it('with approval, only the approval moves the date, and a corrected inspection closes its own hold', async () => {
    const t = await team();
    const lifting = templateOf(t, 'Lifting equipment inspection');
    const item = await register(t, {
      schedules: [
        {
          templateId: lifting.id,
          unit: 'month',
          count: 3,
          noticeDays: 7,
          firstDueOn: today(),
        },
      ],
    });
    const failed = await inspect(t, item.id, 'unsafe', {
      template: 'Lifting equipment inspection',
    });
    expect(failed.status).toBe('submitted');
    expect((await detail(t, item.id)).availability).toBe('unavailable');
    const returned = await review(t, failed.id, {
      to: 'return',
      reason: 'Wrong item was marked as failed',
    });
    expect(returned.status, JSON.stringify(returned.body.error)).toBe(200);
    // Returned for correction: still out of service until an approved result says otherwise.
    expect((await detail(t, item.id)).availability).toBe('unavailable');
    const full = await t.inspector.client.call<InspectionDto>(
      'GET',
      `/projects/${t.projectId}/inspections/${failed.id}`,
    );
    const failing = full.body.data.items.find((i) => i.result === 'fail');
    const fixed = await t.inspector.client.call(
      'PUT',
      `/projects/${t.projectId}/inspections/${failed.id}/items/${failing?.itemKey ?? ''}`,
      { body: { result: 'pass' } },
    );
    expect(fixed.status, JSON.stringify(fixed.body.error)).toBe(200);
    expect((await review(t, failed.id, { to: 'submit' }, t.inspector)).status).toBe(200);
    expect((await detail(t, item.id)).schedules[0]?.lastDoneOn).toBeNull();
    expect((await review(t, failed.id, { to: 'approve' })).status).toBe(200);
    const after = await detail(t, item.id);
    expect(after.availability).toBe('available');
    expect(after.holds[0]?.closeKind).toBe('corrected');
    expect(after.schedules[0]).toMatchObject({
      lastDoneOn: today(),
      nextDueOn: equipmentNextDue(today(), 'month', 3),
    });
  });
});

describe('US-098 / Doc 25: the history stays', () => {
  it('nothing can be deleted, and facts never change', async () => {
    const t = await team();
    const item = await register(t);
    const holdId = await reportUnsafe(t, item.id);
    await maintain(t, item.id);
    await t.officer.client.call('POST', `${base(t)}/${item.id}/certificates`, {
      body: { type: 'insurance', issuer: 'Insurer', issuedOn: day(-5) },
    });
    for (const table of [
      'equipment',
      'equipment_assignment',
      'equipment_schedule',
      'equipment_certificate',
      'equipment_maintenance',
      'equipment_hold',
    ])
      await expect(
        run(`DELETE FROM ${table} WHERE company_id = ?`, t.target.id),
        table,
      ).rejects.toThrow();
    await expect(
      run("UPDATE equipment_maintenance SET description = 'x' WHERE equipment_id = ?", item.id),
    ).rejects.toThrow();
    await expect(
      run('UPDATE equipment_hold SET opened_at = 1 WHERE id = ?', holdId),
    ).rejects.toThrow();
  });

  it('filters by group and hides other projects’ inspections (O-282)', async () => {
    const t = await team();
    const item = await register(t);
    await inspect(t, item.id, 'safe');
    const all = await t.officer.client.call<TimelinePageDto>(
      'GET',
      `${base(t)}/${item.id}/history`,
    );
    expect(all.body.data.items.map((i) => i.action)).toEqual(
      expect.arrayContaining([
        'equipment.registered',
        'equipment.inspected',
        'equipment.inspection_completed',
      ]),
    );
    const some = await t.officer.client.call<TimelinePageDto>(
      'GET',
      `${base(t)}/${item.id}/history?group=details`,
    );
    expect(some.body.data.items.every((i) => i.action === 'equipment.registered')).toBe(true);

    const second = await createProject(t.admin);
    const { account, client } = await signedIn(t.target, 'safety_officer');
    await giveProjectRole(account.id, t.target, second.id, 'safety_officer');
    expect(
      (
        await client.call('POST', `${base(t, second.id)}/assign`, {
          body: { code: item.code, fromOn: today() },
        })
      ).status,
    ).toBe(201);
    const list = await client.call<EquipmentInspectionDto[]>(
      'GET',
      `${base(t, second.id)}/${item.id}/inspections`,
    );
    expect(list.body.data[0]).toMatchObject({
      projectCode: t.projectCode,
      verdict: 'safe',
      reference: null,
      inspectorName: null,
      href: null,
    });
    const history = await client.call<TimelinePageDto>(
      'GET',
      `${base(t, second.id)}/${item.id}/history?group=inspections`,
    );
    const inspected = history.body.data.items.find((i) => i.action === 'equipment.inspected');
    expect(inspected).toMatchObject({ actorName: null });
    expect(inspected?.snapshot).not.toHaveProperty('inspectionReference');
    expect(JSON.stringify(history.body.data)).not.toContain('originProjectId');
  });
});

describe('T-137 daily reminders, T-138 offline pack, access', () => {
  it('sends one digest per type, once, to the managers', async () => {
    const t = await team();
    const a = await register(t);
    const b = await register(t);
    await run(
      'UPDATE equipment_schedule SET next_due_on = ? WHERE equipment_id IN (?, ?)',
      day(-1),
      a.id,
      b.id,
    );
    await t.officer.client.call('POST', `${base(t)}/${a.id}/certificates`, {
      body: {
        type: 'insurance',
        issuer: 'Insurer',
        issuedOn: day(-300),
        expiresOn: day(5),
      },
    });
    const first = await equipmentDueJob.run(jobContext());
    expect(first.failed).toBe(0);
    const overdue = await notices(t.officer, 'equipment.inspection_overdue');
    expect(overdue).toHaveLength(1);
    expect(overdue[0]?.params).toMatchObject({
      count: 2,
      projectCode: t.projectCode,
    });
    expect(await notices(t.officer, 'equipment.certificate_expiring')).toHaveLength(1);
    expect(await notices(t.worker, 'equipment.inspection_overdue')).toHaveLength(0);
    await equipmentDueJob.run(jobContext());
    expect(await notices(t.officer, 'equipment.inspection_overdue')).toHaveLength(1);
  });

  it('serves the pack with an ETag', async () => {
    const t = await team();
    const item = await register(t);
    const first = await t.inspector.client.raw('GET', `${base(t)}/offline-pack`);
    expect(first.status).toBe(200);
    const pack = await first.json<{ data: EquipmentPackDto }>();
    expect(pack.data.items).toMatchObject([
      {
        id: item.id,
        availability: 'available',
        templateIds: [item.schedules[0]?.templateId],
      },
    ]);
    const etag = first.headers.get('ETag') ?? '';
    expect(
      (
        await t.inspector.client.raw('GET', `${base(t)}/offline-pack`, {
          headers: { 'If-None-Match': etag },
        })
      ).status,
    ).toBe(304);
    await reportUnsafe(t, item.id);
    expect(
      (
        await t.inspector.client.raw('GET', `${base(t)}/offline-pack`, {
          headers: { 'If-None-Match': etag },
        })
      ).status,
    ).toBe(200);
  });

  it('keeps photos private to readers and refuses writes in read-only mode', async () => {
    const t = await team();
    const item = await register(t);
    const form = new FormData();
    form.append('file', new File([PNG], 'photo.png', { type: 'image/png' }));
    const added = await t.officer.client.raw('POST', `${base(t)}/${item.id}/files`, { body: form });
    expect(added.status).toBe(201);
    const pdf = new FormData();
    pdf.append(
      'file',
      new File(['%PDF-1.7\n%test content here'], 'a.pdf', {
        type: 'application/pdf',
      }),
    );
    expect(
      (
        await t.officer.client.raw('POST', `${base(t)}/${item.id}/files`, {
          body: pdf,
        })
      ).status,
    ).toBeGreaterThanOrEqual(400);
    const [photo] = (await added.json<{ data: EquipmentDto }>()).data.photos;
    const file = `${base(t)}/${item.id}/files/${photo?.id ?? ''}`;
    expect((await t.worker.client.raw('GET', file)).status).toBe(200);
    const { client: outsider } = await signedIn(t.target, 'worker');
    expect([403, 404]).toContain((await outsider.raw('GET', file)).status);
    expect((await t.officer.client.call('GET', '/equipment')).status).toBe(403);
    expect(
      (await t.manager.client.call<EquipmentPageDto>('GET', '/equipment')).body.data.total,
    ).toBe(1);

    await makeReadOnly(t.target);
    const blocked = await t.worker.client.call('POST', `${base(t)}/${item.id}/report-unsafe`, {
      body: { description: 'Cracked guard' },
    });
    expect(blocked.status).toBeGreaterThanOrEqual(400);
    expect((await t.officer.client.call('GET', `${base(t)}/${item.id}`)).status).toBe(200);
  });
});
