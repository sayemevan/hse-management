import type {
  ActionDto,
  ActivityEntryDto,
  EnvironmentOverviewDto,
  NotificationPageDto,
  SafetyEventDto,
  SafetySettingsDto,
  TimelinePageDto,
  WasteOptionsDto,
  WastePageDto,
  WasteRecordDto,
  WasteTypeDto,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { day, must, type Person, refused, type Team, teamHelpers, today } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, makeReadOnly, createProject, giveProjectRole, sql } = teamHelpers(() => harness);

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

const DAY_MS = 86_400_000;
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
]);

const waste = (t: Team, rest = '') => `/projects/${t.projectId}/waste-records${rest}`;
const events = (t: Team, rest = '') => `/projects/${t.projectId}/safety-events${rest}`;

async function types(t: Team): Promise<WasteTypeDto[]> {
  return must(await t.officer.client.call<WasteOptionsDto>('GET', waste(t, '/options'))).types;
}
async function typeOf(t: Team, hazardous: boolean): Promise<WasteTypeDto> {
  const found = (await types(t)).find((type) => type.hazardous === hazardous);
  if (!found) throw new Error('no waste type');
  return found;
}
const collector = {
  collector: 'Gulf Waste Co.',
  destination: 'Licensed plant 4',
  documentNumber: 'M-77120',
};
async function bodyOf(t: Team, hazardous = false, extra: Record<string, unknown> = {}) {
  return {
    collectedOn: today(),
    typeId: (await typeOf(t, hazardous)).id,
    quantity: 1.25,
    unit: 't',
    treatment: 'recycling',
    ...(hazardous ? collector : {}),
    ...extra,
  };
}
async function add(t: Team, hazardous = false, extra: Record<string, unknown> = {}, who?: Person) {
  return must(
    await (who ?? t.officer).client.call<WasteRecordDto>('POST', waste(t), {
      body: await bodyOf(t, hazardous, extra),
    }),
    201,
  );
}
async function attach(t: Team, id: string, kind: string, who = t.officer) {
  const form = new FormData();
  form.append('file', new File([PNG], 'proof.png', { type: 'image/png' }));
  form.append('kind', kind);
  const response = await who.client.raw('POST', waste(t, `/${id}/files`), { body: form });
  return { status: response.status, body: await response.json<{ data: WasteRecordDto }>() };
}
async function overview(t: Team, who: Person = t.officer) {
  return who.client.call<EnvironmentOverviewDto>('GET', `/projects/${t.projectId}/environment/overview`);
}
async function eventType(t: Team, seedKey: 'observation' | 'spill'): Promise<string> {
  const data = must(await overview(t));
  const id = seedKey === 'spill' ? data.spillTypeId : data.observationTypeId;
  if (!id) throw new Error(`no ${seedKey} type`);
  return id;
}
const spill = (extra: Record<string, unknown> = {}) => ({
  substance: 'oil',
  quantity: 40,
  unit: 'l',
  reached: ['hard_surface'],
  contained: 'yes',
  ...extra,
});
async function report(t: Team, who: Person, extra: Record<string, unknown>) {
  return who.client.call<SafetyEventDto>('POST', events(t), {
    body: {
      typeId: await eventType(t, 'spill'),
      title: 'Oil leak at generator 2',
      description: 'The hose of generator 2 leaks on the slab.',
      occurredAt: Date.now() - 3_600_000,
      reportedSeverity: 'medium',
      ...extra,
    },
  });
}
const noticesOf = async (who: Person, type: string) =>
  must(await who.client.call<NotificationPageDto>('GET', '/notifications')).items.filter(
    (n) => n.type === type,
  );

describe('US-103 waste types', () => {
  it('seeds twelve once, and protects the hazardous mark of a type in use', async () => {
    const t = await team();
    const settings = '/environment-settings/waste-types';
    const seeded = must(await t.manager.client.call<{ types: WasteTypeDto[] }>('GET', settings)).types;
    expect(seeded).toHaveLength(12);
    const record = await add(t);
    const used = seeded.find((type) => type.id === record.typeId) as WasteTypeDto;
    const body = { nameEn: used.nameEn, nameAr: used.nameAr, unit: used.unit };
    refused(
      await t.manager.client.call('PATCH', `${settings}/${used.id}`, {
        body: { ...body, hazardous: !used.hazardous },
      }),
      409,
      'WASTE_TYPE_IN_USE',
    );
    must(
      await t.manager.client.call('PATCH', `${settings}/${used.id}`, {
        body: { ...body, nameEn: 'Renamed waste', hazardous: used.hazardous },
      }),
    );
    // The record keeps the name it was made with.
    const again = must(await t.officer.client.call<WasteRecordDto>('GET', waste(t, `/${record.id}`)));
    expect(again.typeNameEn).toBe(used.nameEn);

    must(await t.manager.client.call('POST', `${settings}/${used.id}/retire`));
    refused(
      await t.officer.client.call('POST', waste(t), {
        body: { ...(await bodyOf(t)), typeId: used.id },
      }),
      409,
      'WASTE_TYPE_INACTIVE',
    );
    expect(must(await t.manager.client.call<{ types: WasteTypeDto[] }>('GET', settings)).types).toHaveLength(12);
  });

  it('adds, orders and refuses a name twice; only settings managers', async () => {
    const t = await team();
    const settings = '/environment-settings/waste-types';
    const body = { nameEn: 'Site cabins', nameAr: 'كبائن', hazardous: false, unit: 'piece', position: 1 };
    refused(await t.officer.client.call('POST', settings, { body }), 403);
    const units = (await types(t)).map((type) => type.unit);
    const added = must(
      await t.manager.client.call<WasteTypeDto>('POST', settings, { body: { ...body, unit: units[0] } }),
      201,
    );
    expect((await types(t))[0]?.id).toBe(added.id);
    refused(
      await t.manager.client.call('POST', settings, { body: { ...body, unit: units[0] } }),
      409,
      'CONFLICT',
    );
  });
});

describe('US-103 waste records', () => {
  it('numbers, totals per unit, counts and filters', async () => {
    const t = await team();
    const first = await add(t);
    expect(first.reference).toBe(`${t.projectCode}-WST-0001`);
    await add(t, false, { quantity: 0.1, treatment: 'landfill' });
    await add(t, false, { quantity: 0.2 });
    const oil = await add(t, true, { quantity: 200, unit: 'l' });
    expect(oil.proofMissing).toBe(true);
    const all = must(await t.officer.client.call<WastePageDto>('GET', waste(t)));
    expect(all.total).toBe(4);
    expect(all.totals).toEqual(
      expect.arrayContaining([
        { unit: 't', quantity: 1.55 },
        { unit: 'l', quantity: 200 },
      ]),
    );
    expect(all.counts).toEqual({ all: 4, proofMissing: 1 });
    const missing = must(await t.officer.client.call<WastePageDto>('GET', waste(t, '?proof=missing')));
    expect(missing.items.map((i) => i.id)).toEqual([oil.id]);
    expect(missing.counts.all).toBe(4);
    expect(must(await t.officer.client.call<WastePageDto>('GET', waste(t, '?search=gulf'))).total).toBe(1);
    expect(must(await t.officer.client.call<WastePageDto>('GET', waste(t, '?search=WST-0002'))).total).toBe(1);
    expect(must(await t.officer.client.call<WastePageDto>('GET', waste(t, '?treatment=landfill'))).total).toBe(1);

    expect((await attach(t, oil.id, 'transport_document')).body.data.proofMissing).toBe(true);
    const proved = await attach(t, oil.id, 'disposal_proof');
    expect(proved.status).toBe(201);
    expect(proved.body.data.proofMissing).toBe(false);
    const after = must(await t.officer.client.call<WastePageDto>('GET', waste(t)));
    expect(after.counts.proofMissing).toBe(0);
    expect(after.items.some((w) => w.proofMissing)).toBe(false);
    const file = proved.body.data.files[1];
    const opened = await t.officer.client.raw('GET', waste(t, `/${oil.id}/files/${file?.id ?? ''}`));
    expect(opened.status).toBe(200);
    expect(opened.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const removed = must(
      await t.officer.client.call<WasteRecordDto>('DELETE', waste(t, `/${oil.id}/files/${file?.id ?? ''}`)),
    );
    expect(removed.proofMissing).toBe(true);
  });

  it('checks dates and what hazardous waste needs', async () => {
    const t = await team();
    for (const extra of [{ collectedOn: day(1) }, { collectedOn: day(-91) }, { quantity: 0 }])
      refused(
        await t.officer.client.call('POST', waste(t), { body: await bodyOf(t, false, extra) }),
        422,
        'VALIDATION_FAILED',
      );
    const missing = await t.officer.client.call('POST', waste(t), {
      body: await bodyOf(t, true, { documentNumber: '' }),
    });
    refused(missing, 422, 'VALIDATION_FAILED');
    expect(missing.body.error.details?.[0]?.path).toBe('documentNumber');
    await add(t, false, { collectedOn: day(-90) });
  });

  it('changes for seven days with a version; files stay possible; voids with a reason', async () => {
    const t = await team();
    const record = await add(t, false, {}, t.officer);
    const path = waste(t, `/${record.id}`);
    const body = { ...(await bodyOf(t, false, { quantity: 2 })), version: record.version };
    const saved = must(await t.officer.client.call<WasteRecordDto>('PATCH', path, { body }));
    expect(saved.quantity).toBe(2);
    refused(await t.officer.client.call('PATCH', path, { body }), 409, 'CONFLICT');
    await sql('DROP TRIGGER waste_record_identity');
    await sql('UPDATE waste_record SET created_at = ? WHERE id = ?', Date.now() - 8 * DAY_MS, record.id);
    refused(
      await t.officer.client.call('PATCH', path, { body: { ...body, version: saved.version } }),
      409,
      'WASTE_RECORD_LOCKED',
    );
    const later = await attach(t, record.id, 'photo');
    expect(later.status).toBe(201);
    const voidBody = { version: later.body.data.version, reason: 'Entered twice' };
    const voided = must(
      await t.manager.client.call<WasteRecordDto>('POST', `${path}/void`, { body: voidBody }),
    );
    expect(voided).toMatchObject({ voided: true, voidReason: 'Entered twice' });
    expect((await attach(t, record.id, 'photo')).status).toBe(409);
    expect(must(await t.officer.client.call<WastePageDto>('GET', waste(t))).total).toBe(0);
    const withVoided = must(await t.officer.client.call<WastePageDto>('GET', waste(t, '?voided=true')));
    expect(withVoided).toMatchObject({ total: 1, totals: [] });
    await expect(sql('UPDATE waste_record SET quantity = 9 WHERE id = ?', record.id)).rejects.toThrow(/voided/);
    await expect(sql('DELETE FROM waste_record WHERE id = ?', record.id)).rejects.toThrow(/never deleted/);
  });

  it('gives each of two people recording at once a number of their own', async () => {
    const t = await team();
    const body = await bodyOf(t);
    const made = await Promise.all(
      Array.from({ length: 5 }, () => t.officer.client.call<WasteRecordDto>('POST', waste(t), { body })),
    );
    expect(new Set(made.map((m) => must(m, 201).reference)).size).toBe(5);
  });

  it('raises an environmental action that links back', async () => {
    const t = await team();
    const record = await add(t, true);
    const withAction = must(
      await t.officer.client.call<WasteRecordDto>('POST', waste(t, `/${record.id}/actions`), {
        body: { title: 'Get the disposal certificate', ownerId: t.supervisor.id, dueOn: day(5) },
      }),
      201,
    );
    const actionId = withAction.actions[0]?.id ?? '';
    const action = must(
      await t.officer.client.call<ActionDto>('GET', `/projects/${t.projectId}/actions/${actionId}`),
    );
    expect(action.topic).toBe('environment');
    expect(JSON.stringify(action.source)).toContain(`${record.reference} · `);
    const page = must(await overview(t));
    expect(page.actions).toMatchObject({ open: 1, overdue: 0 });
    expect(page.waste).toMatchObject({ proofMissing: 1 });
  });

  it('keeps out readers without the permission, other projects and closed states', async () => {
    const t = await team();
    const record = await add(t);
    refused(await t.worker.client.call('GET', waste(t)), 403);
    refused(await t.inspector.client.call('POST', waste(t), { body: await bodyOf(t) }), 403);
    const other = await createProject(t.admin.client);
    await giveProjectRole(t.officer.id, t.target, other.id, 'safety_officer');
    refused(
      await t.officer.client.call('GET', `/projects/${other.id}/waste-records/${record.id}`),
      404,
    );
    const stranger = await team();
    refused(await stranger.admin.client.call('GET', waste(t)), 404);
    await sql("UPDATE project SET status = 'on_hold' WHERE id = ?", t.projectId);
    await add(t);
    refused(
      await t.officer.client.call('POST', waste(t, `/${record.id}/actions`), {
        body: { title: 'Get the certificate', ownerId: t.supervisor.id, dueOn: day(5) },
      }),
      409,
      'PROJECT_NOT_ACCEPTING_RECORDS',
    );
    const body = await bodyOf(t);
    await sql("UPDATE project SET status = 'closed' WHERE id = ?", t.projectId);
    refused(await t.officer.client.call('POST', waste(t), { body }), 409, 'PROJECT_NOT_ACCEPTING_RECORDS');
    await makeReadOnly(t.target);
    must(await t.officer.client.call('GET', waste(t)));
    refused(await t.officer.client.call('POST', waste(t), { body }), 403);
  });

  it('shows waste on no timeline', async () => {
    const t = await team();
    await add(t);
    const page = must(
      await t.admin.client.call<TimelinePageDto>('GET', `/projects/${t.projectId}/timeline`),
    );
    expect(page.items.some((i: ActivityEntryDto) => i.action.startsWith('waste_record'))).toBe(false);
  });
});

describe('US-101, US-102 environmental events', () => {
  it('reports an observation without spill details, counted on the Environment tab', async () => {
    const t = await team();
    const created = must(
      await report(t, t.worker, {
        typeId: await eventType(t, 'observation'),
        title: 'Dust from the access road',
        description: 'No water truck since this morning.',
      }),
      201,
    );
    expect(created.spill ?? null).toBeNull();
    const page = must(await overview(t));
    expect(page.events).toMatchObject({ open: 1, significantSpills: 0 });
    expect(page.events?.items[0]?.id).toBe(created.id);
  });

  it('keeps spill details and warns once about a significant spill', async () => {
    const t = await team();
    const small = must(await report(t, t.supervisor, { spill: spill() }), 201);
    expect(small.spill).toMatchObject({ substance: 'oil', quantity: 40, reached: ['hard_surface'] });
    expect(await noticesOf(t.manager, 'safety_event.significant_spill')).toHaveLength(0);
    const big = must(
      await report(t, t.supervisor, { spill: spill({ reached: ['soil', 'drain'], contained: 'no' }) }),
      201,
    );
    expect(await noticesOf(t.manager, 'safety_event.significant_spill')).toHaveLength(1);
    // A first report is one line on the timeline, not also a change of its spill details.
    const lines = must(
      await t.admin.client.call<TimelinePageDto>('GET', `/projects/${t.projectId}/timeline?limit=100`),
    ).items.filter((e) => e.action === 'safety_event.spill_updated');
    expect(lines).toHaveLength(0);
    expect(must(await overview(t)).events).toMatchObject({ open: 2, significantSpills: 1 });
    const listed = must(
      await t.officer.client.call<{ items: { id: string }[] }>('GET', events(t, '?environment=significant')),
    );
    expect(listed.items.map((i) => i.id)).toEqual([big.id]);
    // O-290: a significant spill is investigated whatever its severity.
    const settings = must(await t.admin.client.call<SafetySettingsDto>('GET', '/safety-event-settings'));
    const reviewed = must(
      await t.officer.client.call<SafetyEventDto>('POST', events(t, `/${big.id}/classify`), {
        body: { categoryIds: [settings.lists.category[0]?.id], severity: 'low' },
      }),
    );
    expect(reviewed.status).toBe('reported');
    refused(
      await t.officer.client.call('POST', events(t, `/${big.id}/transitions`), {
        body: { to: 'close', summary: 'Nothing more to do here.' },
      }),
      409,
      'SAFETY_EVENT_INVESTIGATION_REQUIRED',
    );
  });

  it('accepts a quick report without details, and asks for them before the review ends', async () => {
    const t = await team();
    const quick = await report(t, t.worker, {});
    const event = must(quick, 201);
    const settings = must(await t.admin.client.call<SafetySettingsDto>('GET', '/safety-event-settings'));
    const body = { categoryIds: [settings.lists.category[0]?.id], severity: 'low' };
    const classified = must(
      await t.officer.client.call<SafetyEventDto>('POST', events(t, `/${event.id}/classify`), { body }),
    );
    expect(classified.spillMissing).toBe(true);
    refused(
      await t.officer.client.call('POST', events(t, `/${event.id}/transitions`), {
        body: { to: 'close', summary: 'Nothing more to do here.' },
      }),
      422,
      'SPILL_DETAILS_REQUIRED',
    );
    const reviewed = must(
      await t.officer.client.call<SafetyEventDto>('POST', events(t, `/${event.id}/classify`), {
        body: { ...body, spill: spill(), spillReason: 'Details from the site visit' },
      }),
    );
    expect(reviewed.spill).toMatchObject({ substance: 'oil' });
  });
});

describe('US-105 overview', () => {
  it('has a part per permission and is refused without any', async () => {
    const t = await team();
    const worker = await overview(t, t.worker);
    if (worker.status === 200) expect(worker.body.data.waste).toBeNull();
    const officer = must(await overview(t));
    expect(officer.can).toEqual({ report: true, recordWaste: true, inspect: true });
    expect(officer.inspections?.categoryId).toBeTruthy();
    await sql(
      "DELETE FROM role_permission WHERE role_code = 'client' AND permission_code IN ('projects.safety_events.view','projects.actions.view','projects.inspections.view','projects.waste.view')",
    );
    refused(await overview(t, t.client), 403);
  });
});
