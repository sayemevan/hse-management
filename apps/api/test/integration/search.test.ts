import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  type ActionDto,
  COMPANY_ROLES,
  type DocumentOptionsDto,
  type DrillDto,
  type EquipmentDto,
  type EquipmentOptionsDto,
  type InspectionCategoryDto,
  type InspectionDto,
  type PermitDto,
  type PermitTemplateOptionDto,
  PROJECT_ROLES,
  type RiskAssessmentDto,
  type SafetyEventDto,
  type SafetySettingsDto,
  type SavedFilterDto,
  type SearchDto,
  type SearchOptionsDto,
  type SearchType,
  type TemplateDetailDto,
  type ToolboxTalkDto,
  type ToolboxTalkTopicDto,
  type WasteOptionsDto,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { registerSearchSource, searchSourceOf } from '../../src/platform/search';
import { drills, held } from '../support/emergency';
import { PDF } from '../support/files';
import { day, must, type Person, refused, type Team, teamHelpers, today } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, crew, createProject, giveProjectRole, makeReadOnly, signedIn, sql } =
  teamHelpers(() => harness);

beforeAll(async () => {
  harness = await startIntegrationEnv();
  world = await build();
});
afterAll(async () => {
  await harness.dispose();
});

const HOUR = 3_600_000;
/** One record of each type about "رافعة" / crane, made through the API: keys are written by it. */
interface World {
  t: Team;
  ids: Record<SearchType, string>;
}
let world: World;

const p = (t: Team, rest: string) => `/projects/${t.projectId}/${rest}`;

async function build(): Promise<World> {
  const t = await team();
  const call = async <T>(who: Person, method: string, path: string, body?: unknown, status = 201) =>
    must(await who.client.call<T>(method, path, body === undefined ? {} : { body }), status);

  const settings = await call<SafetySettingsDto>(t.admin, 'GET', '/safety-event-settings', undefined, 200);
  const event = await call<SafetyEventDto>(t.worker, 'POST', p(t, 'safety-events'), {
    typeId: settings.types.find((type) => type.nameEn === 'Unsafe Condition')?.id,
    title: 'Crane رافعة hook without latch',
    description: 'Seen near gate 3 by Karim.',
    occurredAt: Date.now() - HOUR,
    reportedSeverity: 'high',
  });
  const action = await call<ActionDto>(t.officer, 'POST', p(t, 'actions'), {
    title: 'Replace the crane رافعة hook latch',
    ownerId: t.officer.id,
    dueOn: day(2),
  });
  const assessment = await call<RiskAssessmentDto>(t.officer, 'POST', p(t, 'risk-assessments'), {
    kind: 'jsa',
    title: 'Crane رافعة lifting of steel beams',
    scope: 'Lifting and placing steel beams with a mobile crane.',
  });
  const templates = await call<PermitTemplateOptionDto[]>(
    t.officer,
    'GET',
    p(t, 'permit-templates'),
    undefined,
    200,
  );
  const permit = await call<PermitDto>(t.officer, 'POST', p(t, 'permits'), {
    templateId: templates[0]?.id,
  });
  await call<PermitDto>(
    t.officer,
    'PATCH',
    p(t, `permits/${permit.id}`),
    {
      version: permit.version,
      description: 'Crane رافعة work at height',
      startsAt: Date.now() + HOUR,
      endsAt: Date.now() + 5 * HOUR,
    },
    200,
  );
  const [topic] = await call<ToolboxTalkTopicDto[]>(
    t.officer,
    'GET',
    p(t, 'toolbox-talk-topics'),
    undefined,
    200,
  );
  const talk = await call<ToolboxTalkDto>(t.officer, 'POST', p(t, 'toolbox-talks'), {
    topicId: topic?.id,
    date: today(),
    startTime: '07:00',
    durationMinutes: 15,
    crewText: 'Crane رافعة crew',
  });
  const waste = await call<WasteOptionsDto>(t.officer, 'GET', p(t, 'waste-records/options'), undefined, 200);
  const record = await call<{ id: string }>(t.officer, 'POST', p(t, 'waste-records'), {
    collectedOn: today(),
    typeId: waste.types.find((type) => !type.hazardous)?.id,
    quantity: 1.5,
    unit: 't',
    treatment: 'recycling',
    collector: 'Crane رافعة Scrap Co.',
  });
  const drill: DrillDto = await held(t, { title: 'Crane رافعة rescue drill' });
  const equipmentOptions = await call<EquipmentOptionsDto>(t.officer, 'GET', p(t, 'equipment/options'), undefined, 200);
  const crane = await call<EquipmentDto>(t.officer, 'POST', p(t, 'equipment'), {
    code: 'TC-01',
    name: 'Tower crane رافعة',
    categoryId: equipmentOptions.categories.find((c) => c.nameEn?.toLowerCase().includes('tool'))?.id,
    fromOn: today(),
    schedules: [],
  });
  const [category] = await call<InspectionCategoryDto[]>(t.admin, 'GET', '/inspection-categories', undefined, 200);
  const template = await call<TemplateDetailDto>(t.admin, 'POST', '/inspection-templates', {
    nameEn: 'Crane daily check',
    nameAr: 'فحص الرافعة اليومي',
    categoryId: category?.id,
  });
  await call(
    t.admin,
    'PUT',
    `/inspection-templates/${template.id}/draft`,
    {
      nameEn: 'Crane daily check',
      nameAr: 'فحص الرافعة اليومي',
      expectedUpdatedAt: template.draft?.updatedAt,
      content: {
        results: ['pass', 'fail'],
        scoring: { method: 'none' },
        needsApproval: false,
        areaRequired: false,
        sections: [
          {
            key: crypto.randomUUID(),
            title: { en: 'Hook', ar: 'الخطاف' },
            items: [{ key: crypto.randomUUID(), question: { en: 'Latch works', ar: 'القفل يعمل' } }],
          },
        ],
      },
    },
    200,
  );
  await call(t.admin, 'POST', `/inspection-templates/${template.id}/publish`, undefined, 200);
  const inspection = await call<InspectionDto>(t.officer, 'POST', p(t, 'inspections'), {
    mode: 'plan',
    templateId: template.id,
    inspectorId: t.inspector.id,
    plannedOn: today(),
  });
  const options = await call<DocumentOptionsDto>(t.officer, 'GET', p(t, 'documents/options'), undefined, 200);
  const form = new FormData();
  form.append('file', new File([PDF()], 'crane.pdf'));
  form.append(
    'data',
    JSON.stringify({ title: 'Crane رافعة method statement', categoryId: options.categories[0]?.id }),
  );
  const uploaded = await t.officer.client.raw('POST', p(t, 'documents'), { body: form });
  const document = (await uploaded.json<{ data: { id: string } }>()).data;
  const [member] = await crew(t, ['Crane رافعة Operator']);
  await call(
    t.admin,
    'PATCH',
    `/projects/${t.projectId}`,
    {
      name: 'Crane رافعة yard',
      version: must(
        await t.admin.client.call<{ version: number }>('GET', `/projects/${t.projectId}`),
      ).version,
    },
    200,
  );
  return {
    t,
    ids: {
      project: t.projectId,
      document: document.id,
      inspection: inspection.id,
      safety_event: event.id,
      permit: permit.id,
      risk_assessment: assessment.id,
      action: action.id,
      toolbox_talk: talk.id,
      equipment: crane.id,
      waste: record.id,
      drill: drill.id,
      workforce: member?.id ?? '',
    },
  };
}

const search = async (who: Person, query: string) =>
  must(await who.client.call<SearchDto>('GET', `/search?${query}`));
const q = (text: string) => `q=${encodeURIComponent(text)}`;
const idsOf = (result: SearchDto) =>
  Object.fromEntries(result.groups.map((g) => [g.type, g.items.map((i) => i.id)]));

describe('PLT-44, US-079 global search', () => {
  it('finds all twelve types, whatever the spelling', async () => {
    const { t, ids } = world;
    const expected = Object.fromEntries(Object.entries(ids).map(([type, id]) => [type, [id]]));
    for (const text of ['رافعة', 'رافعه', 'رَافِعَة', 'CRANE', 'رافعة crane'])
      expect(idsOf(await search(t.admin, q(text))), text).toEqual(expected);
    const [project] = (await search(t.admin, q('crane yard'))).groups;
    expect(project?.items[0]).toMatchObject({
      type: 'project',
      reference: t.projectCode,
      href: `/projects/${t.projectId}`,
    });
  });

  it('finds a number in every form, the full number on top', async () => {
    const { t, ids } = world;
    for (const text of [`${t.projectCode}-PTW-0001`, 'PTW-0001', 'ptw-1', 'ptw ١']) {
      const result = await search(t.admin, q(text));
      expect(idsOf(result), text).toEqual({ permit: [ids.permit] });
      expect(result.groups[0]?.items[0]).toMatchObject({
        exact: true,
        reference: `${t.projectCode}-PTW-0001`,
        href: `/projects/${t.projectId}/permits/${ids.permit}`,
      });
      expect(result.exact?.id ?? null, text).toBe(text.startsWith(t.projectCode) ? ids.permit : null);
    }
    const one = idsOf(await search(t.admin, q('1')));
    expect(one.permit).toEqual([ids.permit]);
    expect(one.waste).toEqual([ids.waste]);
    expect((await search(t.admin, q('NOPE-9-PTW-0001'))).groups).toEqual([]);
    expect(idsOf(await search(t.admin, q('tc-01'))).equipment).toEqual([ids.equipment]);
  });

  it('shows each person what the lists show them and nothing more', async () => {
    const { t, ids } = world;
    const lists: Partial<Record<SearchType, string>> = {
      project: '/projects?search=crane',
      document: p(t, 'documents?search=crane'),
      inspection: p(t, 'inspections?search=crane'),
      safety_event: p(t, 'safety-events?search=crane'),
      permit: p(t, 'permits?search=crane'),
      risk_assessment: p(t, 'risk-assessments?search=crane'),
      action: p(t, 'actions?search=crane'),
      toolbox_talk: p(t, 'toolbox-talks?search=crane'),
      equipment: p(t, 'equipment?search=crane'),
      waste: p(t, 'waste-records?search=crane'),
      drill: p(t, 'emergency/drills'),
      workforce: '/workforce?search=crane',
    };
    const rows = (data: unknown): { id: string }[] => {
      if (Array.isArray(data)) return data as { id: string }[];
      const found = Object.values((data ?? {}) as Record<string, unknown>).find(Array.isArray);
      return ((data as { items?: { id: string }[] } | null)?.items ?? found ?? []) as { id: string }[];
    };
    const people: [string, Person][] = [
      ['admin', t.admin],
      ['reporter', t.worker],
    ];
    // Every role of the product, each held company-wide and on the project.
    for (const role of COMPANY_ROLES) {
      const { account, client } = await signedIn(t.target, role);
      if (PROJECT_ROLES.some((key) => key === role))
        await giveProjectRole(account.id, t.target, t.projectId, role);
      people.push([role, { id: account.id, client }]);
    }
    expect(people.length).toBe(15);
    for (const [name, who] of people) {
      const found = idsOf(await search(who, q('crane')));
      for (const [type, path] of Object.entries(lists)) {
        const answer = await who.client.call('GET', path);
        const listed = answer.status === 200 ? rows(answer.body.data).map((r) => r.id) : [];
        expect(found[type] ?? [], `${name}: ${type}`).toEqual(listed);
      }
      for (const group of Object.values(found)) expect(group.length).toBeLessThanOrEqual(1);
    }
    // A worker finds their own report; nobody without workforce.view gets that group.
    const worker = idsOf(await search(t.worker, q('crane')));
    expect(worker.safety_event).toEqual([ids.safety_event]);
    expect(worker.workforce).toBeUndefined();
    const { account, client } = await signedIn(t.target, 'worker');
    await giveProjectRole(account.id, t.target, t.projectId, 'worker');
    const colleague = idsOf(await search({ id: account.id, client }, q('crane')));
    expect(colleague.safety_event).toBeUndefined();
    // About 200 requests: too many for the usual limit when the whole suite runs.
  }, 90_000);

  it('hides a planned drill and a draft, and other companies entirely', async () => {
    const { t } = world;
    await must(
      await t.officer.client.call('POST', drills(t), {
        body: {
          mode: 'plan',
          type: 'evacuation',
          title: 'Zebra evacuation',
          plannedAt: Date.now() + 48 * HOUR,
          announced: false,
          observerIds: [],
        },
      }),
      201,
    );
    expect(idsOf(await search(t.officer, q('zebra'))).drill).toHaveLength(1);
    expect((await search(t.worker, q('zebra'))).groups).toEqual([]);
    const other = await team();
    expect((await search(other.admin, q('crane'))).groups).toEqual([]);
    expect((await search(other.admin, q(`${t.projectCode}-PTW-0001`))).exact).toBeNull();
  });

  it('shows voided records only for their number, marked', async () => {
    const { t } = world;
    const made = must(
      await t.officer.client.call<ActionDto>('POST', p(t, 'actions'), {
        body: { title: 'Quokka fence', ownerId: t.officer.id, dueOn: day(1) },
      }),
      201,
    );
    expect(idsOf(await search(t.admin, q('quokka'))).action).toEqual([made.id]);
    await sql('UPDATE action SET voided_at = 1, voided_by = ? WHERE id = ?', t.admin.id, made.id);
    expect((await search(t.admin, q('quokka'))).groups).toEqual([]);
    expect((await search(t.admin, q(made.reference))).exact).toMatchObject({ id: made.id, ended: 'voided' });
  });

  it('finds the new words after an edit, not the old ones', async () => {
    const { t, ids } = world;
    const edits: [SearchType, string, Record<string, unknown>][] = [
      ['risk_assessment', 'risk-assessments', { title: 'Axolotl lifting' }],
      ['safety_event', 'safety-events', { title: 'Axolotl hook' }],
      ['toolbox_talk', 'toolbox-talks', { crewText: 'Axolotl crew' }],
      ['permit', 'permits', { description: 'Axolotl work' }],
      ['drill', 'emergency/drills', { title: 'Axolotl drill' }],
    ];
    const before: Record<string, unknown> = {};
    const change = async (type: SearchType, path: string, body: Record<string, unknown>) => {
      const at = p(t, `${path}/${ids[type]}`);
      const { client } = type === 'safety_event' ? t.worker : t.officer;
      const row = must(await client.call<Record<string, unknown>>('GET', at));
      for (const key of Object.keys(body)) before[type] = { [key]: row[key] };
      must(await client.call('PATCH', at, { body: { version: row.version, ...body } }));
    };
    for (const [type, path, body] of edits) await change(type, path, body);
    const found = idsOf(await search(t.officer, q('axolotl')));
    expect(Object.keys(found).sort()).toEqual(edits.map(([type]) => type).sort());
    const old = idsOf(await search(t.officer, q('رافعة')));
    for (const [type, path] of edits) {
      expect(old[type], type).toBeUndefined();
      await change(type, path, before[type] as Record<string, unknown>);
    }
  });

  it('treats special characters as text and takes 100 Arabic letters', async () => {
    const { t } = world;
    for (const text of ['%%', '__', "o'", '\\\\', '--'])
      expect((await search(t.admin, q(text))).groups, text).toEqual([]);
    const long = 'رافعة '.repeat(17).slice(0, 100).trim();
    expect((await search(t.admin, q(long))).groups.length).toBe(12);
    for (const path of [
      'actions', 'inspections', 'safety-events', 'permits', 'risk-assessments', 'toolbox-talks',
      'equipment', 'waste-records', 'documents',
    ]) {
      const answer = await t.admin.client.call('GET', p(t, `${path}?search=${encodeURIComponent('ا'.repeat(100))}`));
      expect(answer.status, path).toBe(200);
    }
    for (const path of ['/projects', '/workforce', '/users'])
      expect(
        (await t.admin.client.call('GET', `${path}?search=${encodeURIComponent('ا'.repeat(100))}`)).status,
        path,
      ).toBe(200);
    for (const bad of ['', 'a', 'x'.repeat(101)])
      refused(await t.admin.client.call('GET', `/search?${q(bad)}`), 422);
    expect((await t.admin.client.call('GET', '/search?q=crane', { token: null })).status).toBe(401);
  });

  it('answers without a source that fails, and names it', async () => {
    const { t } = world;
    const source = searchSourceOf('permit');
    if (!source) throw new Error('no permit source');
    registerSearchSource({ ...source, select: () => ({ broken: { getSQL: () => source.searchKey.getSQL() } }), visible: () => {
      throw new Error('broken');
    } });
    try {
      const result = await search(t.admin, q('crane'));
      expect(result.unavailable).toEqual(['permit']);
      expect(result.groups).toHaveLength(11);
      refused(await t.admin.client.call('GET', '/search?q=crane&type=permit'), 500);
    } finally {
      registerSearchSource(source);
    }
  });

  it('serves a reader on 150 projects within the parameter limit', async () => {
    const { t, ids } = world;
    const reader = t.inspector;
    const now = Date.now();
    const statements = Array.from({ length: 150 }, (_, i) => {
      const id = crypto.randomUUID();
      return [
        harness.env.DB.prepare(
          `INSERT INTO project (id, company_id, code, name, client_name, country_code, start_date, status,
             status_changed_at, search_key, created_at, updated_at)
           VALUES (?, ?, ?, 'Many', 'C', 'SA', '2026-01-01', 'active', 0, ?, 0, ?)`,
        ).bind(id, t.target.id, `MANY-${String(i)}`, `many-${String(i)} wombat`, now + i),
        harness.env.DB.prepare(
          `INSERT INTO user_role (id, user_id, role_code, scope_level, company_id, project_id, created_at, updated_at)
           VALUES (?, ?, 'inspector', 'project', ?, ?, 0, 0)`,
        ).bind(crypto.randomUUID(), reader.id, t.target.id, id),
      ];
    }).flat();
    await harness.env.DB.batch(statements);
    const result = await search(reader, q('wombat'));
    expect(result.groups).toMatchObject([{ type: 'project', more: true }]);
    expect(result.groups[0]?.items).toHaveLength(5);
    const page = await search(reader, `${q('wombat')}&type=project&offset=25`);
    expect(page.groups[0]?.items).toHaveLength(25);
    expect(idsOf(await search(reader, q('crane'))).inspection).toEqual([ids.inspection]);
  });
});

describe('PLT-44 migration (T-159)', () => {
  it('fills the search keys of existing rows exactly as the application writes them', async () => {
    const { t } = world;
    const tricky = 'أحْمَد إبراهيم آل مؤسسة ١٢٣ Über  O\'Neil مدرسة ىئ';
    must(
      await t.officer.client.call('POST', p(t, 'actions'), {
        body: { title: tricky, ownerId: t.officer.id, dueOn: day(3) },
      }),
      201,
    );
    must(
      await t.officer.client.call('POST', p(t, 'waste-records'), {
        body: {
          collectedOn: today(),
          typeId: must(await t.officer.client.call<WasteOptionsDto>('GET', p(t, 'waste-records/options'))).types.find(
            (type) => !type.hazardous,
          )?.id,
          quantity: 1,
          unit: 't',
          treatment: 'recycling',
          collector: tricky,
        },
      }),
      201,
    );
    const migration = readFileSync(
      join(import.meta.dirname, '../../migrations/0031_sprint17_seed_triggers_search_keys.sql'),
      'utf8',
    );
    const updates = migration
      .split('--> statement-breakpoint')
      .map((part) => part.replace(/^\s*--.*$/gm, '').trim())
      .filter((part) => /^UPDATE `\w+` SET `search_key`/.test(part));
    expect(updates.length).toBe(12);
    for (const update of updates) {
      const table = /^UPDATE `(\w+)`/.exec(update)?.[1] ?? '';
      const keys = () => sql(`select id, search_key from "${table}" order by id`);
      const written = await keys();
      await sql(update);
      expect(await keys(), table).toEqual(written);
    }
  });
});

describe('US-080 filters', () => {
  it('narrows by project, state, date and person, and says what is left out', async () => {
    const { t, ids } = world;
    const result = await search(t.admin, `${q('crane')}&from=${today()}&to=${today()}`);
    expect(result.leftOut.filter((x) => x.type === 'workforce')).toEqual([
      { type: 'workforce', filter: 'date' },
    ]);
    const dated = idsOf(result);
    expect(dated.inspection).toEqual([ids.inspection]);
    expect(dated.waste).toEqual([ids.waste]);
    expect(dated.action).toBeUndefined();
    const mine = idsOf(await search(t.admin, `${q('crane')}&person=${t.worker.id}`));
    expect(mine).toEqual({ safety_event: [ids.safety_event] });
    const open = idsOf(await search(t.admin, `${q('crane')}&state=open`));
    expect(open.permit).toEqual([ids.permit]);
    expect(open.project).toEqual([ids.project]);
    expect(idsOf(await search(t.admin, `${q('crane')}&state=finished`)).permit).toBeUndefined();
    const elsewhere = await createProject(t.admin.client);
    const none = await search(t.admin, `${q('crane')}&project=${elsewhere.id}`);
    expect(none.groups).toEqual([]);
    expect(
      idsOf(await search(t.admin, `${q('crane')}&project=${elsewhere.id},${t.projectId}`)).equipment,
    ).toEqual([ids.equipment]);
    const all = await search(t.admin, 'type=permit&status=draft');
    expect(idsOf(all)).toEqual({ permit: [ids.permit] });
    refused(await t.admin.client.call('GET', '/search?q=crane&status=draft'), 422);
    refused(await t.admin.client.call('GET', '/search?type=permit&status=nope'), 422);
    refused(
      await t.admin.client.call('GET', `/search?q=crane&from=${today()}&to=${day(-1)}`),
      422,
    );
  });

  it('offers only what the reader may see', async () => {
    const { t } = world;
    const options = must(await t.client.client.call<SearchOptionsDto>('GET', '/search/options'));
    expect(options.projects.map((x) => x.id)).toEqual([t.projectId]);
    expect(options.types).not.toContain('workforce');
    const admin = must(await t.admin.client.call<SearchOptionsDto>('GET', '/search/options'));
    expect(admin.types).toHaveLength(12);
  });

  it('adds the missing list filters', async () => {
    const { t, ids } = world;
    const items = async (path: string) =>
      must(await t.admin.client.call<{ items: { id: string }[] }>('GET', p(t, path))).items.map(
        (x) => x.id,
      );
    // It happened an hour ago: yesterday, just after midnight.
    expect(await items(`safety-events?reporter=${t.worker.id}&from=${day(-1)}&to=${today()}`)).toEqual([
      ids.safety_event,
    ]);
    expect(await items(`safety-events?reporter=${t.officer.id}`)).toEqual([]);
    expect(await items(`safety-events?to=${day(-3)}`)).toEqual([]);
    expect(await items(`permits?from=${today()}&to=${day(1)}`)).toEqual([ids.permit]);
    expect(await items(`permits?from=${day(3)}`)).toEqual([]);
    expect(await items(`risk-assessments?from=${day(-30)}`)).toEqual([]);
    const projects = async (query: string) =>
      must(await t.admin.client.call<{ id: string }[]>('GET', `/projects?pageSize=100&${query}`)).map(
        (x) => x.id,
      );
    expect(await projects('client=riyadh&search=yard')).toEqual([t.projectId]);
    expect(await projects('client=nobody')).toEqual([]);
    expect(await projects('search=yard&startFrom=2026-12-02')).toEqual([]);
    expect(await projects('search=yard&startTo=2026-12-01')).toEqual([t.projectId]);
  });
});

describe('US-081 saved filters', () => {
  const path = '/me/saved-filters';
  const save = (who: Person, body: Record<string, unknown>) =>
    who.client.call<SavedFilterDto>('POST', path, {
      body: { list: 'actions', name: 'Urgent', params: { priority: 'high,critical' }, ...body },
    });
  const mine = async (who: Person, query: string) =>
    must(await who.client.call<SavedFilterDto[]>('GET', `${path}?${query}`));

  it('keeps a user’s own filters, one default per list', async () => {
    const t = await team();
    const a = must(await save(t.officer, { isDefault: true }), 201);
    const b = must(await save(t.officer, { name: 'Late', params: { due: 'overdue' }, isDefault: true }), 201);
    expect((await mine(t.officer, 'list=actions')).map((f) => [f.id, f.isDefault])).toEqual([
      [b.id, true],
      [a.id, false],
    ]);
    refused(await save(t.officer, { name: 'URGENT' }), 409, 'SAVED_FILTER_NAME_TAKEN');
    expect((await save(t.officer, { list: 'waste', params: { proof: 'missing' } })).status).toBe(201);
    refused(await save(t.officer, { name: 'Bad', params: { priority: 'nope' } }), 422);
    refused(await save(t.officer, { name: 'Empty', params: { nonsense: 'x' } }), 422);
    expect(await mine(t.pm, 'list=actions')).toEqual([]);
    refused(await t.pm.client.call('PATCH', `${path}/${a.id}`, { body: { name: 'Mine' } }), 404);
    refused(await t.pm.client.call('DELETE', `${path}/${a.id}`), 404);
    const renamed = must(
      await t.officer.client.call<SavedFilterDto>('PATCH', `${path}/${a.id}`, {
        body: { name: 'Top', params: { priority: 'critical' }, isDefault: true },
      }),
    );
    expect(renamed).toMatchObject({ name: 'Top', params: { priority: 'critical' }, isDefault: true });
    expect((await mine(t.officer, 'list=actions')).filter((f) => f.isDefault)).toHaveLength(1);
    must(await t.officer.client.call('DELETE', `${path}/${a.id}`));
  });

  it('ties project values to the project, and drops what is no longer valid', async () => {
    const t = await team();
    const place = crypto.randomUUID();
    refused(await save(t.officer, { params: { place } }), 422);
    const kept = must(await save(t.officer, { params: { place }, projectId: t.projectId }), 201);
    expect(kept.projectId).toBe(t.projectId);
    const free = must(await save(t.officer, { name: 'Free', projectId: t.projectId }), 201);
    expect(free.projectId).toBeNull();
    expect((await mine(t.officer, 'list=actions')).map((f) => f.id)).toEqual([free.id]);
    expect(await mine(t.officer, `list=actions&project=${t.projectId}`)).toHaveLength(2);
    await sql(`UPDATE saved_filter SET params = '{"priority":"gone","due":"overdue"}' WHERE id = ?`, free.id);
    expect((await mine(t.officer, 'list=actions'))[0]).toMatchObject({
      params: { due: 'overdue' },
      dropped: ['priority'],
    });
  });

  it('stops at 20 per list and works in a read-only company', async () => {
    const t = await team();
    await makeReadOnly(t.target);
    for (let i = 1; i <= 20; i += 1) must(await save(t.officer, { name: `Filter ${String(i)}` }), 201);
    refused(await save(t.officer, { name: 'One more' }), 422, 'SAVED_FILTER_LIMIT');
  });

  it('follows a removed role at once', async () => {
    const t = await team();
    const other = await createProject(t.admin.client, { name: 'Pangolin site' });
    expect((await search(t.officer, q('pangolin'))).groups).toEqual([]);
    const role = await giveProjectRole(t.officer.id, t.target, other.id, 'safety_officer');
    expect(idsOf(await search(t.officer, q('pangolin'))).project).toEqual([other.id]);
    await sql('DELETE FROM user_role WHERE id = ?', role);
    expect((await search(t.officer, q('pangolin'))).groups).toEqual([]);
  });
});
