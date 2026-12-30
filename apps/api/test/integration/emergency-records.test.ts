import { addIsoMonths, zonedIsoDate, type DrillCrewDto, type DrillDto, type DrillPageDto, type EmergencyOverviewDto, type ResponseDto, type ResponseEntryDto, type ResponsePageDto, type SafetyEventDto, type SafetySettingsDto } from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MIN, DAY_MS, at, get, post, patch, noticesOf, upload, approved, drills, held, results, logs, start } from '../support/emergency';
import { day, must, refused, today, type Person, type Team, teamHelpers } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, crew, sql } = teamHelpers(() => harness);

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

describe('US-109 drills', () => {
  it('hides a planned drill until it is held', async () => {
    const t = await team();
    const drill = must(
      await post<DrillDto>(t.officer, drills(t), {
        mode: 'plan',
        type: 'evacuation',
        title: 'Unannounced evacuation',
        plannedAt: Date.now() + DAY_MS,
        announced: false,
        coordinatorId: t.supervisor.id,
      }),
      201,
    );
    expect(drill.reference).toBe(`${t.projectCode}-DRL-0001`);
    expect(await noticesOf(t.supervisor, 'emergency.drill_planned')).toHaveLength(1);
    expect((await get<DrillPageDto>(t.worker, drills(t))).total).toBe(0);
    expect((await get<EmergencyOverviewDto>(t.worker, at(t))).drills.planned).toBe(0);
    refused(await t.worker.client.call('GET', drills(t, `/${drill.id}`)), 404);
    const move = (who: Person, body: object) =>
      post<DrillDto>(who, drills(t, `/${drill.id}/transitions`), { version: drill.version, ...body });
    refused(await move(t.supervisor, { transition: 'close' }), 403);
    refused(await move(t.supervisor, { transition: 'hold', heldAt: Date.now() + 5 * MIN }), 422);
    must(await move(t.supervisor, { transition: 'hold', heldAt: Date.now() }));
    const seen = await get<DrillDto>(t.worker, drills(t, `/${drill.id}`));
    expect(seen.participants).toBeNull();
    refused(await move(t.officer, { transition: 'cancel', reason: 'Bad weather' }), 409, 'DRILL_TRANSITION_NOT_ALLOWED');
  });

  it('takes the roll call and refuses to close until everything is there', async () => {
    const t = await team();
    const people = await crew(t, ['Ali Hassan', 'Badr Saleh', 'Chen Wei']);
    const drill = await held(t);
    const path = drills(t, `/${drill.id}`);
    const close = (d: DrillDto, who = t.officer) =>
      post<DrillDto>(who, `${path}/transitions`, { transition: 'close', version: d.version });
    const empty = await close(drill);
    refused(empty, 422, 'DRILL_INCOMPLETE');
    expect(empty.body.error.details?.map((d) => d.message)).toContain('participants');

    const lookup = await get<DrillCrewDto>(t.officer, `${path}/crew?search=badr`);
    expect(lookup.workers.map((w) => w.name)).toEqual(['Badr Saleh']);
    expect(lookup.employers).toEqual(['Al-Bina Co.']);
    expect(lookup.positions).toHaveLength(1);
    refused(await t.worker.client.call('GET', `${path}/crew`), 403, 'FORBIDDEN');

    let now = must(await post<DrillDto>(t.officer, `${path}/participants`, { loadCrew: {} }), 201);
    expect(now.counts.notMarked).toBe(3);
    expect(now.participants?.[0]).toMatchObject({ name: 'Ali Hassan', company: 'Al-Bina Co.' });
    refused(
      await post(t.officer, `${path}/participants`, { workforceMemberId: people[0]?.id }),
      409,
      'CONFLICT',
    );
    must(await post(t.officer, `${path}/participants`, { headcount: { name: 'Delivery drivers', count: 3 } }), 201);
    const badr = now.participants?.find((p) => p.name === 'Badr Saleh')?.id ?? '';
    must(await patch(t.officer, `${path}/participants/${badr}`, { result: 'missing' }));
    now = must(await patch<DrillDto>(t.officer, `${path}/participants`));
    expect(now).toMatchObject({ tookPart: 2, missing: 1, headcount: 3 });
    expect(now.incomplete.map((m) => m.part)).toEqual(
      expect.arrayContaining(['missing_note', 'alarm_at', 'ended_at', 'result', 'findings']),
    );
    must(await patch(t.officer, `${path}/participants/${badr}`, { note: 'In the welfare area' }));
    now = await get<DrillDto>(t.officer, path);
    refused(
      await patch(t.officer, path, results(now, { accountedAt: (now.heldAt ?? 0) + MIN })),
      422,
    );
    now = must(await patch<DrillDto>(t.officer, path, results(now, { result: 'needs_improvement' })));
    expect(now.evacuationMinutes).toBe(9);
    expect(now.incomplete.map((m) => m.part)).toEqual(['improvements']);
    now = must(await post<DrillDto>(t.officer, `${path}/improvements`, { text: 'No sounder in the welfare area' }), 201);
    expect(now.incomplete.map((m) => m.part)).toEqual(['improvement_answer']);
    const improvement = now.improvements[0]?.id ?? '';
    now = must(
      await post<DrillDto>(t.officer, `${path}/improvements/${improvement}/actions`, {
        title: 'Fit an alarm sounder',
        ownerId: t.supervisor.id,
        dueOn: day(10),
      }),
      201,
    );
    expect(now.incomplete).toEqual([]);
    refused(
      await patch(t.officer, `${path}/improvements/${improvement}`, { noActionReason: 'Not needed' }),
      409,
    );
    refused(await t.officer.client.call('DELETE', `${path}/improvements/${improvement}`), 409);
    refused(await close(now, t.supervisor), 403);
    now = must(await close(now));
    expect(now).toMatchObject({ status: 'closed', transitions: [] });
    // The list and the Emergency tab count the same people as the record.
    const { tookPart, missing, headcount } = now;
    expect(tookPart).toBeGreaterThan(0);
    expect((await get<DrillPageDto>(t.officer, drills(t))).items[0]).toMatchObject({ tookPart, missing, headcount });
    expect((await get<EmergencyOverviewDto>(t.officer, at(t))).drills.last).toMatchObject({ tookPart, missing, headcount });
    expect(await noticesOf(t.pm, 'emergency.drill_closed')).toHaveLength(1);

    refused(await patch(t.officer, path, { version: now.version, title: 'Another title' }), 409, 'DRILL_LOCKED');
    refused(await patch(t.officer, `${path}/participants`), 409, 'DRILL_LOCKED');
    for (const statement of [
      "UPDATE emergency_drill SET title = 'x' WHERE id = ?",
      'DELETE FROM emergency_drill WHERE id = ?',
      'DELETE FROM emergency_drill_participant WHERE drill_id = ?',
      "UPDATE emergency_improvement SET text = 'x' WHERE owner_id = ?",
    ])
      await expect(sql(statement, drill.id)).rejects.toThrow();
  });

  it('loads a crew of 200 people', async () => {
    const t = await team();
    const [first] = await crew(t, ['Person 000']);
    const copy = async (table: string, columns: Record<string, string>, where: string) => {
      const info = await harness.env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
      const names = info.results.map((c) => c.name);
      const select = names.map((n) => columns[n] ?? `s."${n}"`).join(', ');
      await sql(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 199)
         INSERT INTO ${table} (${names.map((n) => `"${n}"`).join(', ')}) SELECT ${select} FROM ${table} s, n WHERE s.${where} = ?`,
        first?.id,
      );
    };
    const id = "substr(s.id, 1, 24) || printf('%012d', n.i)";
    const member = "substr(s.workforce_member_id, 1, 24) || printf('%012d', n.i)";
    await copy('workforce_member', { id, full_name: "'Person ' || printf('%03d', n.i)", employee_id: 'NULL', employee_id_key: 'NULL' }, 'id');
    await copy('workforce_assignment', { id, workforce_member_id: member }, 'workforce_member_id');
    const drill = await held(t);
    const loaded = must(
      await post<DrillDto>(t.officer, drills(t, `/${drill.id}/participants`), { loadCrew: {} }),
      201,
    );
    expect(loaded.counts.notMarked).toBe(200);
  });

  it('moves the next due date with closed drills only, and a fire drill can count as both', async () => {
    const t = await team();
    await approved(t);
    const next = async () =>
      Object.fromEntries(
        (await get<DrillPageDto>(t.officer, drills(t))).next.map((n) => [n.type, n.dueOn]),
      );
    expect(await next()).toEqual({
      fire: addIsoMonths(today(), 6),
      evacuation: addIsoMonths(today(), 12),
    });
    const heldAt = Date.now() - 20 * DAY_MS;
    const heldOn = zonedIsoDate(heldAt, 'Asia/Riyadh');
    let drill = await held(t, { heldAt });
    expect((await next()).fire).toBe(addIsoMonths(today(), 6));
    drill = must(
      await post<DrillDto>(t.officer, drills(t, `/${drill.id}/participants`), { visitor: { name: 'Visitor One' } }),
      201,
    );
    drill = must(
      await patch<DrillDto>(t.officer, drills(t, `/${drill.id}`), results(drill, { countsAsEvacuation: true })),
    );
    must(
      await post(t.officer, drills(t, `/${drill.id}/transitions`), { transition: 'close', version: drill.version }),
    );
    expect(await next()).toEqual({ fire: addIsoMonths(heldOn, 6), evacuation: addIsoMonths(heldOn, 12) });
  });

  it('uses the plan’s scenario and assembly points; checks dates and people', async () => {
    const t = await team();
    await approved(t);
    const drill = await held(t, { scenarioKey: 's1', assemblyPointKeys: ['a1'] });
    expect(drill.scenario?.title).toBe('Fire');
    expect(drill.assemblyPoints).toEqual([{ key: 'a1', name: 'Gate 3' }]);
    const plan = (extra: object) =>
      post(t.officer, drills(t), { mode: 'plan', type: 'fire', title: 'Fire drill', plannedAt: Date.now() + DAY_MS, ...extra });
    refused(await plan({ plannedAt: Date.now() + 400 * DAY_MS }), 422);
    refused(await plan({ coordinatorId: t.worker.id }), 422);
    refused(await plan({ scenarioKey: 'nope' }), 422);
    refused(
      await post(t.supervisor, drills(t), { mode: 'plan', type: 'fire', title: 'Fire drill', plannedAt: Date.now() + DAY_MS }),
      403,
    );
    refused(
      await post(t.officer, drills(t), { mode: 'record', type: 'fire', title: 'Old drill', heldAt: Date.now() - 31 * DAY_MS }),
      422,
    );
    expect((await upload(t.officer, drills(t, `/${drill.id}/files`))).status).toBe(201);
    refused(await t.inspector.client.call('PATCH', drills(t, `/${drill.id}`), { body: results(drill) }), 403);
  });
});

describe('US-110 response logs', () => {
  async function event(t: Team, who: Person): Promise<SafetyEventDto> {
    const settings = await get<SafetySettingsDto>(t.admin, '/safety-event-settings');
    return must(
      await post<SafetyEventDto>(who, `/projects/${t.projectId}/safety-events`, {
        typeId: settings.types.find((type) => type.nameEn === 'Unsafe Condition')?.id,
        title: 'Fire in cable store',
        description: 'Cables caught fire next to the welding bay.',
        occurredAt: Date.now() - 60 * MIN,
        reportedSeverity: 'high',
      }),
      201,
    );
  }

  it('starts with two fields, warns at once and hides itself from workers and clients', async () => {
    const t = await team();
    const log = must(await start(t), 201);
    expect(log.reference).toBe(`${t.projectCode}-ERL-0001`);
    const [notice] = await noticesOf(t.manager, 'emergency.response_started');
    expect(notice?.params.urgent).toBe(true);
    expect(await noticesOf(t.supervisor, 'emergency.response_started')).toHaveLength(0);
    for (const who of [t.worker, t.client]) {
      refused(await who.client.call('GET', logs(t)), 404);
      refused(await who.client.call('GET', logs(t, `/${log.id}`)), 404);
      expect(await noticesOf(who, 'emergency.response_started')).toHaveLength(0);
    }
    refused(await start(t, t.inspector), 403);
    refused(await start(t, t.supervisor, { startedAt: Date.now() - 31 * DAY_MS }), 422);
  });

  it('adds entries once, corrects without hiding, and never changes one', async () => {
    const t = await team();
    const startedAt = Date.now() - 60 * MIN;
    const log = must(await start(t, t.supervisor, { startedAt }), 201);
    const path = logs(t, `/${log.id}/entries`);
    const add = (who: Person, body: object) =>
      post<{ items: ResponseEntryDto[] }>(who, path, { id: crypto.randomUUID(), ...body });
    const id = crypto.randomUUID();
    must(await add(t.supervisor, { id, kind: 'alarm_raised', happenedAt: startedAt }), 201);
    expect(must(await add(t.supervisor, { id, kind: 'alarm_raised', happenedAt: startedAt }), 201).items).toHaveLength(1);
    refused(await add(t.supervisor, { kind: 'note' }), 422);
    refused(await add(t.supervisor, { kind: 'note', text: 'Early', happenedAt: startedAt - 5 * MIN }), 422);
    refused(await add(t.supervisor, { kind: 'note', text: 'Late', happenedAt: Date.now() + 5 * MIN }), 422);
    refused(await add(t.inspector, { kind: 'area_safe' }), 403);
    const both = await Promise.all([
      add(t.supervisor, { kind: 'service_called' }),
      add(t.officer, { kind: 'evacuation_started' }),
      add(t.officer, { kind: 'note', text: 'Road closed at gate 1' }),
    ]);
    for (const result of both) must(result, 201);
    const fixed = must(
      await add(t.officer, { kind: 'alarm_raised', happenedAt: startedAt + MIN, correctsId: id }),
      201,
    ).items;
    expect(fixed).toHaveLength(5);
    expect(fixed.find((e) => e.id === id)?.corrected).toBe(true);
    refused(await add(t.officer, { kind: 'area_safe', correctsId: id }), 422);
    await expect(sql("UPDATE emergency_response_entry SET text = 'x' WHERE id = ?", id)).rejects.toThrow(/never change/);
    await expect(sql('DELETE FROM emergency_response_entry WHERE id = ?', id)).rejects.toThrow(/never/);
    // A start after the first entry can't be right.
    refused(
      await patch(t.officer, logs(t, `/${log.id}`), { version: log.version, startedAt: startedAt + 30 * MIN }),
      422,
    );
  });

  it('closes with a summary, a linked event and answered improvements', async () => {
    const t = await team();
    await approved(t);
    const log = must(await start(t), 201);
    expect(log.planRevision).toBe(0);
    const path = logs(t, `/${log.id}`);
    const close = (version: number, who = t.officer) =>
      post<ResponseDto>(who, `${path}/transitions`, { transition: 'close', kind: 'completed', version });
    refused(await close(log.version), 422, 'RESPONSE_INCOMPLETE');
    const found = await event(t, t.officer);
    let now = must(
      await patch<ResponseDto>(t.officer, path, {
        version: log.version,
        endedAt: Date.now(),
        services: [],
        accountedFor: 'yes',
        planFollowed: 'partly',
        outcome: 'Fire out after eight minutes, nobody hurt.',
        safetyEventId: found.id,
      }),
    );
    expect(now.incomplete.map((m) => m.part)).toEqual(['plan_note']);
    expect(now.safetyEvent?.reference).toContain('-EVT-');
    now = must(await patch<ResponseDto>(t.officer, path, { version: now.version, planNote: 'Gate 3 was blocked' }));
    now = must(await post<ResponseDto>(t.officer, `${path}/improvements`, { text: 'Move the cable store away' }), 201);
    const improvement = now.improvements[0]?.id ?? '';
    now = must(
      await patch<ResponseDto>(t.officer, `${path}/improvements/${improvement}`, { noActionReason: 'Done the same day' }),
    );
    refused(await close(now.version, t.supervisor), 403);
    const linked = await get<ResponsePageDto>(t.officer, logs(t, `?event=${found.id}`));
    expect(linked.items.map((i) => i.id)).toEqual([log.id]);
    now = must(await close(now.version));
    expect(now).toMatchObject({ status: 'closed', closeKind: 'completed' });
    expect(await noticesOf(t.supervisor, 'emergency.response_closed')).toHaveLength(1);
    refused(await patch(t.officer, path, { version: now.version, lessons: 'More' }), 409, 'RESPONSE_CLOSED');
    refused(
      await post(t.officer, `${path}/entries`, { id: crypto.randomUUID(), kind: 'area_safe' }),
      409,
      'RESPONSE_CLOSED',
    );
    await expect(sql("UPDATE emergency_response SET outcome = 'x' WHERE id = ?", log.id)).rejects.toThrow(/closed/);
    await expect(sql('DELETE FROM emergency_response WHERE id = ?', log.id)).rejects.toThrow(/never deleted/);
  });

  it('closes a log started by mistake with a reason only, and names no hidden or foreign event', async () => {
    const t = await team();
    const log = must(await start(t), 201);
    const stranger = await team();
    const foreign = await event(stranger, stranger.officer);
    refused(
      await patch(t.officer, logs(t, `/${log.id}`), { version: log.version, safetyEventId: foreign.id }),
      422,
      'VALIDATION_FAILED',
    );
    const own = await event(t, t.officer);
    let now = must(
      await patch<ResponseDto>(t.officer, logs(t, `/${log.id}`), { version: log.version, safetyEventId: own.id }),
    );
    await sql(
      "DELETE FROM role_permission WHERE role_code = 'supervisor' AND permission_code = 'projects.safety_events.view'",
    );
    const seen = await get<ResponseDto>(t.supervisor, logs(t, `/${log.id}`));
    expect(seen.safetyEvent).toEqual({ id: '', reference: null, title: null, href: null });
    now = must(
      await post<ResponseDto>(t.officer, logs(t, `/${log.id}/transitions`), {
        transition: 'close',
        kind: 'started_in_error',
        version: now.version,
        reason: 'It was a drill',
      }),
    );
    expect(now).toMatchObject({ closeKind: 'started_in_error', closeReason: 'It was a drill' });
  });

  it('stores the plan that applied at the start, also when a newer one was approved since', async () => {
    const t = await team();
    const zero = await approved(t);
    await sql('DROP TRIGGER emergency_plan_approved');
    await sql('UPDATE emergency_plan SET approved_at = ? WHERE id = ?', Date.now() - 10 * DAY_MS, zero.id);
    await approved(t, { changeNote: 'New assembly point' });
    expect(must(await start(t), 201).planRevision).toBe(1);
    const before = must(await start(t, t.supervisor, { startedAt: Date.now() - 2 * DAY_MS }), 201);
    expect(before.planRevision).toBe(0);
    const earlier = must(await start(t, t.supervisor, { startedAt: Date.now() - 20 * DAY_MS }), 201);
    expect(earlier.planRevision).toBeNull();
  });
});
