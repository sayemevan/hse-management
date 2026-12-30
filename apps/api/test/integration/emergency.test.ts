import { addIsoMonths, SCENARIO_OUTLINES, type DrillDto, type EmergencyEquipmentDto, type EmergencyOverviewDto, type EmergencyPackDto, type EmergencyPlanDto, type EmergencyPlanPageDto, type EquipmentOptionsDto, type ProjectContactDto, type TimelinePageDto } from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { emergencyDueJob } from '../../src/modules/emergency';
import { MIN, DAY_MS, at, get, post, patch, noticesOf, upload, contact, addContact, content, save, step, reviewOn, approved, drills, closedDrill, start } from '../support/emergency';
import { day, must, refused, today, type Person, teamHelpers } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, jobContext, sql, makeReadOnly, createProject, giveProjectRole } = teamHelpers(() => harness);

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

describe('PLT-42 overview, pack and visibility', () => {
  it('shows each role its own parts', async () => {
    const t = await team();
    must(await addContact(t), 201);
    must(await start(t), 201);
    const officer = await get<EmergencyOverviewDto>(t.officer, at(t));
    expect(officer.access).toEqual({ view: true, responses: true, record: true, manage: true, approve: false });
    expect(officer.responses?.open).toHaveLength(1);
    expect(officer.plan).toBeNull();
    expect(officer.drills.next).toEqual([]);
    const worker = await get<EmergencyOverviewDto>(t.worker, at(t));
    expect(worker.responses).toBeNull();
    expect(worker.contacts[0]).toMatchObject({ phone: '998', linked: null, left: false });
    const stranger = await team();
    refused(await stranger.admin.client.call('GET', at(t)), 404);
  });

  it('answers an unchanged pack with 304 and a changed one with a new ETag', async () => {
    const t = await team();
    must(await addContact(t), 201);
    const path = at(t, '/offline-pack');
    const first = await t.worker.client.raw('GET', path);
    const etag = first.headers.get('ETag') ?? '';
    const pack = (await first.json<{ data: EmergencyPackDto }>()).data;
    expect(pack.contacts).toHaveLength(1);
    expect(pack.plan).toBeNull();
    const again = () => t.worker.client.raw('GET', path, { headers: { 'if-none-match': etag } });
    expect((await again()).status).toBe(304);
    await approved(t);
    const changed = await again();
    expect(changed.status).toBe(200);
    const plan = (await changed.json<{ data: EmergencyPackDto }>()).data.plan;
    expect(plan?.content.assemblyPoints[0]?.name).toBe('Gate 3');
    // Read-only companies keep reading (D-18).
    await makeReadOnly(t.target);
    expect((await again()).status).toBe(200);
    refused(await addContact(t), 403);
  });

  it('puts only the agreed entries on the timeline, logs only for their readers', async () => {
    const t = await team();
    await approved(t);
    await closedDrill(t);
    must(await start(t), 201);
    const actions = async (who: Person) =>
      (await get<TimelinePageDto>(who, `/projects/${t.projectId}/timeline?limit=100`)).items
        .map((i) => i.action as string)
        .filter((a) => a.startsWith('emergency'));
    expect((await actions(t.officer)).sort()).toEqual([
      'emergency_drill.closed',
      'emergency_drill.held',
      'emergency_plan.approved',
      'emergency_response.started',
    ]);
    await sql(
      "DELETE FROM role_permission WHERE role_code = 'project_manager' AND permission_code = 'projects.emergency.responses.view'",
    );
    const without = await actions(t.pm);
    expect(without).toContain('emergency_drill.closed');
    expect(without).not.toContain('emergency_response.started');
  });
});

describe('US-106 contacts', () => {
  it('adds, orders, changes and removes; external first', async () => {
    const t = await team();
    must(
      await addContact(t, { group: 'team', role: 'first_aider', userId: t.supervisor.id, name: 'Sami', phone: '+966501234567' }),
      201,
    );
    must(await addContact(t), 201);
    let items = must(await addContact(t, { role: 'ambulance', name: 'Ambulance', phone: '997' }), 201).items;
    expect(items.map((c) => c.name)).toEqual(['Civil defence', 'Ambulance', 'Sami']);
    expect(items[2]?.linked).toBe('user');
    items = must(
      await t.officer.client.call<{ items: ProjectContactDto[] }>('PUT', at(t, '/contacts/order'), {
        body: { group: 'external', ids: [items[1]?.id, items[0]?.id] },
      }),
    ).items;
    expect(items[0]?.name).toBe('Ambulance');
    const path = at(t, `/contacts/${items[0]?.id ?? ''}`);
    const body = contact({ role: 'ambulance', name: 'Red Crescent', phone: '997', version: items[0]?.version });
    items = must(await patch<{ items: ProjectContactDto[] }>(t.officer, path, body)).items;
    expect(items[0]?.name).toBe('Red Crescent');
    refused(await patch(t.officer, path, body), 409, 'CONFLICT');
    items = must(await t.officer.client.call<{ items: ProjectContactDto[] }>('DELETE', path)).items;
    expect(items).toHaveLength(2);
    const kept = await harness.env.DB.prepare('SELECT count(*) AS n FROM emergency_contact WHERE project_id = ?')
      .bind(t.projectId)
      .first<{ n: number }>();
    expect(kept?.n).toBe(3);
    // History has the role and the name, never the number.
    const history = await harness.env.DB.prepare(
      "SELECT group_concat(snapshot) AS s FROM activity_entry WHERE entity_type = 'emergency_contact' AND company_id = ?",
    )
      .bind(t.target.id)
      .first<{ s: string }>();
    expect(history?.s).toContain('Red Crescent');
    expect(history?.s).not.toContain('997');
  });

  it('checks numbers, people, the limit and who may change', async () => {
    const t = await team();
    refused(await addContact(t, { group: 'team', role: 'security', name: 'Gate' }), 422);
    refused(await addContact(t, { phone: '12' }), 422);
    refused(await addContact(t, {}, t.worker), 403);
    const stranger = await team();
    refused(
      await addContact(t, { group: 'team', role: 'security', phone: '+966501234567', userId: stranger.worker.id }),
      422,
    );
    for (let i = 0; i < 30; i += 1) must(await addContact(t, { name: `Service ${String(i)}` }), 201);
    refused(await addContact(t), 409, 'EMERGENCY_CONTACT_LIMIT');
  });

  it('warns managers when a linked person has left', async () => {
    const t = await team();
    must(
      await addContact(t, { group: 'team', role: 'security', userId: t.inspector.id, name: 'Omar', phone: '+966501234567' }),
      201,
    );
    await sql('DELETE FROM user_role WHERE user_id = ? AND project_id = ?', t.inspector.id, t.projectId);
    const seen = async (who: Person) =>
      (await get<{ items: ProjectContactDto[] }>(who, at(t, '/contacts'))).items[0]?.left;
    expect(await seen(t.officer)).toBe(true);
    expect(await seen(t.worker)).toBe(false);
  });

  it('copies external services from a project the manager may view', async () => {
    const t = await team();
    const items = must(await addContact(t), 201).items;
    const other = await createProject(t.admin.client);
    await giveProjectRole(t.officer.id, t.target, other.id, 'safety_officer');
    const target = `/projects/${other.id}/emergency/contacts/copy`;
    const body = { fromProjectId: t.projectId, contactIds: items.map((c) => c.id) };
    expect(must(await post<{ items: ProjectContactDto[] }>(t.officer, target, body), 201).items).toHaveLength(1);
    const hidden = await createProject(t.admin.client);
    refused(
      await post(t.officer, at(t, '/contacts/copy'), { ...body, fromProjectId: hidden.id }),
      404,
    );
  });
});

describe('US-107 response plan', () => {
  it('goes from Rev 0 to Rev 1 with one approved plan at a time', async () => {
    const t = await team();
    const zero = await approved(t);
    expect(zero).toMatchObject({ revision: 0, status: 'approved', selfApproved: false });
    expect(await noticesOf(t.pm, 'emergency.plan_submitted')).toHaveLength(1);
    expect(await noticesOf(t.worker, 'emergency.plan_approved')).toHaveLength(1);
    const one = must(await post<EmergencyPlanDto>(t.officer, at(t, '/plan')), 201);
    expect(one).toMatchObject({ revision: 1, status: 'draft' });
    expect(one.content.alarm).toBe(zero.content.alarm);
    refused(await post(t.officer, at(t, '/plan')), 409, 'EMERGENCY_PLAN_OPEN');
    refused(await step(t, t.officer, one, 'submit'), 422, 'EMERGENCY_PLAN_INCOMPLETE');
    const noted = must(await save(t, one, { changeNote: 'Gate 3 is closed until March' }));
    let open = must(await step(t, t.officer, noted, 'submit'));
    refused(await save(t, open), 409, 'EMERGENCY_PLAN_LOCKED');
    open = must(await step(t, t.pm, open, 'return', { reason: 'Name the second gate' }));
    expect(open).toMatchObject({ status: 'draft', returnReason: 'Name the second gate' });
    expect(await noticesOf(t.officer, 'emergency.plan_returned')).toHaveLength(1);
    refused(await t.officer.client.call('DELETE', at(t, `/plan/${open.id}`)), 409, 'EMERGENCY_PLAN_LOCKED');
    open = must(await step(t, t.officer, open, 'submit'));
    open = must(await step(t, t.officer, open, 'withdraw'));
    open = must(await step(t, t.officer, open, 'submit'));
    refused(await step(t, t.pm, open, 'approve', { reviewOn: day(5) }), 422);
    must(await step(t, t.pm, open, 'approve', { reviewOn: reviewOn() }));
    const page = await get<EmergencyPlanPageDto>(t.worker, at(t, '/plan'));
    expect(page.approved?.revision).toBe(1);
    expect(page.earlier.map((e) => e.revision)).toEqual([0]);
    await expect(sql("UPDATE emergency_plan SET content = '{}' WHERE id = ?", zero.id)).rejects.toThrow(/locked/);
    await expect(sql("UPDATE emergency_plan SET content = '{}' WHERE id = ?", open.id)).rejects.toThrow(/locked/);
    await expect(sql('DELETE FROM emergency_plan WHERE id = ?', open.id)).rejects.toThrow(/never deleted/);
  });

  it('refuses an author who approves, unless nobody else can', async () => {
    const t = await team();
    const draft = must(await post<EmergencyPlanDto>(t.officer, at(t, '/plan')), 201);
    const edited = must(await save(t, draft, {}, t.pm));
    const submitted = must(await step(t, t.officer, edited, 'submit'));
    refused(await step(t, t.pm, submitted, 'approve', { reviewOn: reviewOn() }), 403, 'EMERGENCY_SELF_APPROVAL');
    const seen = await get<EmergencyPlanDto>(t.pm, at(t, `/plan/${draft.id}`));
    expect(seen.can).toMatchObject({ approve: false, approveBlockedAsAuthor: true });

    const alone = await team();
    await sql('DELETE FROM user_role WHERE user_id IN (?, ?)', alone.pm.id, alone.manager.id);
    const own = must(await post<EmergencyPlanDto>(alone.admin, at(alone, '/plan')), 201);
    const ready = must(await save(alone, own, {}, alone.admin));
    const sent = must(await step(alone, alone.admin, ready, 'submit'));
    const done = must(await step(alone, alone.admin, sent, 'approve', { reviewOn: reviewOn() }));
    expect(done.selfApproved).toBe(true);
  });

  it('stops an outline nobody checked and a stale save; hides drafts', async () => {
    const t = await team();
    const draft = must(await post<EmergencyPlanDto>(t.officer, at(t, '/plan')), 201);
    const outline = (confirmed: boolean) =>
      content({
        scenarios: [
          {
            key: 's1',
            kind: 'fire',
            title: SCENARIO_OUTLINES.fire.en.title,
            steps: SCENARIO_OUTLINES.fire.en.steps,
            confirmed,
          },
        ],
      });
    const saved = must(await save(t, draft, { content: outline(false) }));
    expect(saved.missing).toEqual([{ part: 'outline_unconfirmed', key: 's1' }]);
    refused(await step(t, t.officer, saved, 'submit'), 422, 'EMERGENCY_PLAN_INCOMPLETE');
    refused(await save(t, draft), 409, 'CONFLICT');
    refused(await t.worker.client.call('GET', at(t, `/plan/${draft.id}`)), 404);
    expect((await get<EmergencyPlanPageDto>(t.worker, at(t, '/plan'))).open).toBeNull();
    const confirmed = must(await save(t, saved, { content: outline(true) }));
    expect(confirmed.missing).toEqual([]);
    must(await t.officer.client.call('DELETE', at(t, `/plan/${draft.id}`)));
    expect((await get<EmergencyPlanPageDto>(t.officer, at(t, '/plan'))).open).toBeNull();
  });

  it('confirms without changes and carries files into the next revision', async () => {
    const t = await team();
    const draft = must(await post<EmergencyPlanDto>(t.officer, at(t, '/plan')), 201);
    const withFile = await upload(t.officer, at(t, `/plan/${draft.id}/files`));
    expect(withFile.status).toBe(201);
    const plan = (await withFile.json<{ data: EmergencyPlanDto }>()).data;
    const submitted = must(await step(t, t.officer, must(await save(t, plan)), 'submit'));
    const done = must(await step(t, t.pm, submitted, 'approve', { reviewOn: reviewOn() }));
    const confirm = { version: done.version, reviewOn: addIsoMonths(today(), 6), note: 'Checked on site' };
    refused(await post(t.officer, at(t, `/plan/${done.id}/confirm`), confirm), 403);
    const again = must(await post<EmergencyPlanDto>(t.pm, at(t, `/plan/${done.id}/confirm`), confirm));
    expect(again).toMatchObject({ revision: 0, reviewOn: confirm.reviewOn });
    expect((await upload(t.officer, at(t, `/plan/${done.id}/files`))).status).toBe(409);
    const next = must(await post<EmergencyPlanDto>(t.officer, at(t, '/plan')), 201);
    expect(next.files).toHaveLength(1);
    must(await t.officer.client.call('DELETE', at(t, `/plan/${next.id}`)));
    const file = done.files[0]?.id ?? '';
    expect((await t.worker.client.raw('GET', at(t, `/plan/${done.id}/files/${file}`))).status).toBe(200);
  });
});

describe('US-108 emergency equipment', () => {
  it('groups marked items by area and counts what needs attention', async () => {
    const t = await team();
    const area = must(
      await t.admin.client.call<{ id: string }>('POST', `/projects/${t.projectId}/places`, {
        body: { level: 'area', name: 'Block B' },
      }),
      201,
    );
    const options = await get<EquipmentOptionsDto>(t.officer, `/projects/${t.projectId}/equipment/options`);
    const kits = options.categories.find((c) => c.nameEn === 'First-aid kits');
    const tools = options.categories.find((c) => c.emergency === false);
    expect(kits?.emergency).toBe(true);
    expect(options.categories.filter((c) => c.emergency)).toHaveLength(7);
    const register = async (code: string, categoryId: string | undefined, place?: object) =>
      must(
        await post(t.officer, `/projects/${t.projectId}/equipment`, {
          code,
          name: `Item ${code}`,
          categoryId,
          fromOn: today(),
          schedules: [],
          ...(place ? { place } : {}),
        }),
        201,
      );
    await register('FA-01', kits?.id);
    await register('FA-03', kits?.id, { areaId: area.id });
    await register('GR-01', tools?.id);
    const list = await get<EmergencyEquipmentDto>(t.officer, at(t, '/equipment'));
    expect(list.groups.map((g) => [g.areaName, g.items.map((i) => i.code)])).toEqual([
      ['Block B', ['FA-03']],
      [null, ['FA-01']],
    ]);
    expect(list.counts).toEqual({ items: 2, doNotUse: 0, overdue: 0, noPlace: 1 });
    const attention = await get<EmergencyEquipmentDto>(t.officer, at(t, '/equipment?attention=true'));
    expect(attention.groups).toHaveLength(1);
    expect((await get<EmergencyOverviewDto>(t.officer, at(t))).equipment).toEqual(list.counts);
    await sql("DELETE FROM role_permission WHERE role_code = 'client' AND permission_code = 'projects.equipment.view'");
    refused(await t.client.client.call('GET', at(t, '/equipment')), 403);
    expect((await get<EmergencyOverviewDto>(t.client, at(t))).equipment).toBeNull();
  });
});

describe('PLT-42 daily job', () => {
  it('sends each notice once, and none for drills without an approved plan', async () => {
    const t = await team();
    const planned = must(
      await post<DrillDto>(t.officer, drills(t), {
        mode: 'plan',
        type: 'fire',
        title: 'Forgotten drill',
        plannedAt: Date.now() + MIN,
        coordinatorId: t.supervisor.id,
      }),
      201,
    );
    const run = (days: number) => emergencyDueJob.run(jobContext(() => Date.now() + days * DAY_MS));
    expect((await run(2)).failed).toBe(0);
    const [late] = await noticesOf(t.supervisor, 'emergency.drill_not_recorded');
    expect(late?.params.drillReference).toBe(planned.reference);
    expect(await noticesOf(t.officer, 'emergency.drill_due')).toHaveLength(0);
    await approved(t, { fireIntervalMonths: 1, evacuationIntervalMonths: 1 });
    await run(20);
    await run(20);
    const due = await noticesOf(t.officer, 'emergency.drill_due');
    expect(due).toHaveLength(1);
    expect(due[0]?.params.drillTypes).toEqual(['fire', 'evacuation']);
    await run(40);
    expect(await noticesOf(t.officer, 'emergency.drill_overdue')).toHaveLength(1);
    await run(350);
    expect(await noticesOf(t.officer, 'emergency.plan_review_due')).toHaveLength(1);
    await run(370);
    await run(371);
    expect(await noticesOf(t.pm, 'emergency.plan_review_overdue')).toHaveLength(1);
    expect(await noticesOf(t.worker, 'emergency.plan_review_overdue')).toHaveLength(0);
    expect(await noticesOf(t.supervisor, 'emergency.drill_not_recorded')).toHaveLength(1);
    // The link opens for its readers only (T-41).
    const target = must(await t.supervisor.client.call<{ route: string | null }>('GET', `/notifications/${late?.id ?? ''}/open`));
    expect(target.route).toBe(`/projects/${t.projectId}/emergency/drills/${planned.id}`);
  });
});
