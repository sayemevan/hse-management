import {
  addIsoDays,
  AUDIT_GROUPS,
  auditActionsOf,
  type AuditEntryDetailDto,
  type AuditLogPageDto,
  auditValueRule,
  generateId,
  PLATFORM_AUDIT_GROUPS,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TestClient } from '../support/http';
import { projectHelpers } from '../support/projects';
import { type SeededCompany, type SeededUser, seedUser } from '../support/seed';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

type Signed = { account: SeededUser; client: TestClient };
let harness: IntegrationEnv;
const helpers = projectHelpers(() => harness);
let company: SeededCompany;
let admin: Signed;
let auditor: Signed;
let owner: TestClient;

beforeAll(async () => {
  harness = await startIntegrationEnv();
  company = await helpers.company();
  admin = await helpers.signedIn(company, 'company_administrator');
  auditor = await helpers.signedIn(company, 'auditor');
  const account = await seedUser(harness.env, { companyId: null });
  owner = new TestClient(harness.env, 'localhost');
  await owner.login(account.email, account.password);
});
afterAll(async () => {
  await harness.dispose();
});

interface Row {
  action: string;
  companyId?: string | null;
  actor?: string | null;
  at?: number;
  entity?: [string, string];
  projectId?: string | undefined;
  outcome?: 'success' | 'failure';
  oldValue?: unknown;
  newValue?: unknown;
}

async function write(row: Row): Promise<string> {
  const { id, statement } = insertOf(row);
  await statement.run();
  return id;
}

/** Hundreds of entries in one batch. */
async function writeAll(rows: Row[]): Promise<string[]> {
  const inserts = rows.map(insertOf);
  await harness.env.DB.batch(inserts.map((insert) => insert.statement));
  return inserts.map((insert) => insert.id);
}

function insertOf(row: Row) {
  const id = generateId();
  const statement = harness.env.DB.prepare(
    `INSERT INTO audit_log (id, occurred_at, actor_user_id, company_id, project_id, action,
       entity_type, entity_id, outcome, old_value, new_value, ip_address, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '10.9.8.7', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120')`,
  )
    .bind(
      id,
      row.at ?? Date.now(),
      row.actor ?? null,
      row.companyId === undefined ? company.id : row.companyId,
      row.projectId ?? null,
      row.action,
      row.entity?.[0] ?? null,
      row.entity?.[1] ?? null,
      row.outcome ?? 'success',
      row.oldValue === undefined ? null : JSON.stringify(row.oldValue),
      row.newValue === undefined ? null : JSON.stringify(row.newValue),
    );
  return { id, statement };
}

const list = (client: TestClient, query = '', base = '/audit-log') =>
  client.call<AuditLogPageDto>('GET', `${base}${query}`);
const open = (client: TestClient, id: string, base = '/audit-log') =>
  client.call<AuditEntryDetailDto>('GET', `${base}/${id}`);
const idsOf = (page: AuditLogPageDto) => page.items.map((item) => item.id);
/** A day of its own in the past, so that a test sees only its own entries. */
const dayAt = (day: string, hour = 9) => Date.parse(`${day}T0${String(hour)}:00:00+03:00`);
const on = (day: string) => `?from=${day}&to=${day}`;

describe('PLT-47 who may read', () => {
  it('needs audit.view, and platform.audit.view on the platform', async () => {
    const worker = await helpers.signedIn(company, 'worker');
    expect((await list(worker.client)).status).toBe(403);
    expect((await list(auditor.client)).status).toBe(200);
    // The platform's addresses don't exist on a company's subdomain.
    expect((await list(admin.client, '', '/platform/audit-log')).status).toBe(404);
    expect((await list(owner, '', '/platform/audit-log')).status).toBe(200);
  });

  it('has no route that writes', async () => {
    const id = await write({ action: 'project.created' });
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      expect((await admin.client.call(method, `/audit-log/${id}`, { body: {} })).status).toBe(404);
    }
    await expect(
      harness.env.DB.prepare('DELETE FROM audit_log WHERE id = ?').bind(id).run(),
    ).rejects.toThrow();
    await expect(
      harness.env.DB.prepare("UPDATE audit_log SET action = 'x' WHERE id = ?").bind(id).run(),
    ).rejects.toThrow();
  });

  it('shows sign-ins and devices only with users.view, payments only with subscription.view', async () => {
    const day = '2026-03-01';
    const at = dayAt(day);
    const login = await write({ action: 'auth.login.failed', at, outcome: 'failure' });
    const payment = await write({ action: 'payment.confirmed', at: at + 1 });
    const place = await write({ action: 'place.created', at: at + 2, newValue: { name: 'Zone' } });
    // HSE Director: audit.view without subscription.view is what the matrix decides.
    const rights = async (person: Signed) => {
      const me = await person.client.call<{ permissions: string[] }>('GET', '/auth/me');
      return new Set(me.body.data.permissions);
    };
    for (const role of ['auditor', 'hse_director', 'company_administrator'] as const) {
      const person = await helpers.signedIn(company, role);
      const granted = await rights(person);
      expect(granted.has('audit.view')).toBe(true);
      const ids = idsOf((await list(person.client, on(day))).body.data);
      expect(ids).toContain(place);
      expect(ids.includes(login)).toBe(granted.has('users.view'));
      expect(ids.includes(payment)).toBe(granted.has('subscription.view'));
      expect((await open(person.client, login)).status).toBe(granted.has('users.view') ? 200 : 404);
      expect((await open(person.client, place)).body.data.device !== null).toBe(
        granted.has('users.view'),
      );
    }
  });
});

describe('PLT-47 filters and paging', () => {
  const day = '2026-02-10';

  it('filters by person, group, action, project, outcome and record, also combined', async () => {
    const project = await helpers.createProject(admin.client);
    const at = dayAt(day);
    const permitId = generateId();
    const mine = { at, actor: admin.account.id, projectId: project.id };
    const approved = await write({
      ...mine,
      action: 'permit.step_approved',
      entity: ['permit', permitId],
    });
    const refused = await write({ ...mine, action: 'permit.approved', outcome: 'failure' });
    const inspection = await write({ ...mine, action: 'inspection.closed', projectId: undefined });
    const system = await write({ at, action: 'permit.expired', entity: ['permit', permitId] });
    const find = async (extra: string) =>
      idsOf((await list(auditor.client, `${on(day)}${extra}`)).body.data).sort();

    expect(await find('')).toEqual([approved, refused, inspection, system].sort());
    expect(await find(`&person=${admin.account.id}`)).toEqual([approved, refused, inspection].sort());
    expect(await find('&group=permits')).toEqual([approved, refused, system].sort());
    expect(await find('&action=permit.expired')).toEqual([system]);
    expect(await find('&group=permits&action=inspection.closed')).toEqual([]);
    expect(await find(`&project=${project.id}`)).toEqual([approved, refused].sort());
    expect(await find('&outcome=failure')).toEqual([refused]);
    expect(await find(`&entity=permit:${permitId}`)).toEqual([approved, system].sort());
    expect(await find(`&person=${admin.account.id}&group=permits&outcome=success`)).toEqual([
      approved,
    ]);
    const { items } = (await list(auditor.client, on(day))).body.data;
    expect(items.find((item) => item.id === system)?.actor).toBeNull();
    expect(items.find((item) => item.id === approved)).toMatchObject({
      actor: { name: 'Test User', former: false },
      group: 'permits',
      // The permit doesn't exist: no number and no link, but the entry stays.
      record: { type: 'permit', label: null, route: null },
    });
  });

  it('pages through entries of the same millisecond, each exactly once', async () => {
    const other = '2026-02-11';
    const written: string[] = [];
    for (let i = 0; i < 53; i += 1) {
      written.push(await write({ action: 'place.created', at: dayAt(other) }));
    }
    const first = (await list(auditor.client, on(other))).body.data;
    expect(first.items).toHaveLength(50);
    const rest = (
      await list(
        auditor.client,
        `${on(other)}&before=${encodeURIComponent(first.nextBefore ?? '')}`,
      )
    ).body.data;
    expect(rest.nextBefore).toBeNull();
    expect([...idsOf(first), ...idsOf(rest)].sort()).toEqual([...written].sort());
  });

  it('reads 7 days unless asked, at most 92, in the company time zone', async () => {
    const now = (await list(auditor.client)).body.data;
    expect((Date.parse(now.to) - Date.parse(now.from)) / 86_400_000).toBe(6);
    expect((await list(auditor.client, '?from=2026-01-01&to=2026-04-02')).status).toBe(200);
    const long = await list(auditor.client, '?from=2026-01-01&to=2026-04-03');
    expect(long.status).toBe(422);
    expect((await list(auditor.client, '?from=2026-02-02&to=2026-02-01')).status).toBe(422);
    // 00:30 in Riyadh is still the day before in UTC.
    const night = await write({
      action: 'place.created',
      at: Date.parse('2026-02-20T00:30:00+03:00'),
    });
    expect(idsOf((await list(auditor.client, on('2026-02-20'))).body.data)).toEqual([night]);
    expect(idsOf((await list(auditor.client, on('2026-02-19'))).body.data)).toEqual([]);
  });

  it('answers nothing for ids of another company', async () => {
    const other = await helpers.company();
    const stranger = await helpers.signedIn(other, 'company_administrator');
    const foreignProject = await helpers.createProject(stranger.client);
    const foreign = await write({
      action: 'place.created',
      companyId: other.id,
      actor: stranger.account.id,
      projectId: foreignProject.id,
      entity: ['project', foreignProject.id],
    });
    expect((await open(auditor.client, foreign)).status).toBe(404);
    expect((await open(auditor.client, generateId())).status).toBe(404);
    for (const filter of [
      `person=${stranger.account.id}`,
      `project=${foreignProject.id}`,
      `entity=project:${foreignProject.id}`,
    ]) {
      expect((await list(auditor.client, `?${filter}`)).body.data.items).toEqual([]);
    }
    // Somebody of the platform, or of another company, has no name here.
    const visit = await write({ action: 'place.updated', actor: stranger.account.id });
    expect((await open(auditor.client, visit)).body.data.actor).toEqual({
      id: stranger.account.id,
      name: null,
      former: false,
    });
  });
});

describe('PLT-47 values', () => {
  const SECRET = 'Zyxw-secret';

  /** Opens every entry in both logs, a few at a time; returns how many each log showed. */
  async function openAll(ids: string[]) {
    const shown = { company: 0, platform: 0 };
    for (let start = 0; start < ids.length; start += 10) {
      const some = ids.slice(start, start + 10);
      const mine = await Promise.all(some.map((id) => open(admin.client, id)));
      const platform = await Promise.all(some.map((id) => open(owner, id, '/platform/audit-log')));
      expect(JSON.stringify([...mine, ...platform].map((answer) => answer.body))).not.toContain(
        SECRET,
      );
      shown.company += mine.filter((answer) => answer.status === 200).length;
      shown.platform += platform.filter((answer) => answer.status === 200).length;
    }
    return shown;
  }

  // A test per group: together they are hundreds of requests.
  it.each(AUDIT_GROUPS)('sends no personal text of any action, in either log: %s', async (group) => {
    const personal = {
      email: SECRET,
      phone: SECRET,
      contactPhone: SECRET,
      mobile: SECRET,
      nationality: SECRET,
      note: SECRET,
      restrictionNote: SECRET,
      medicalResult: { text: SECRET },
      body: SECRET,
      worker: SECRET,
      witness: SECRET,
      person: SECRET,
      injury: SECRET,
      attendee: SECRET,
      crew: [SECRET],
      items: [{ name: SECRET, phone: SECRET }],
      altName: SECRET,
      description: SECRET,
    };
    const day = addIsoDays('2026-01-01', AUDIT_GROUPS.indexOf(group));
    const rows = auditActionsOf(group)
      .filter((action) => auditValueRule(action) !== 'open')
      .map((action): Row => {
        // This note is the System Owner's own text, and only the platform's page shows it.
        const { note: _own, ...rest } = personal;
        const values = action === 'company.suspension_lifted' ? rest : personal;
        return { action, at: dayAt(day), oldValue: values, newValue: values };
      });
    if (rows.length === 0) return;
    const shown = await openAll(await writeAll(rows));
    // Not empty by accident.
    expect(shown.company).toBe(rows.length);
    expect(shown.platform).toBe(PLATFORM_AUDIT_GROUPS.includes(group as never) ? rows.length : 0);
    // The lists carry no values at all.
    for (const [client, base] of [
      [admin.client, '/audit-log'],
      [owner, '/platform/audit-log'],
    ] as const) {
      expect(JSON.stringify((await list(client, on(day), base)).body)).not.toContain(SECRET);
    }
  });

  it('hides sensitive and unknown actions, also under names that other actions show', async () => {
    const values = { name: SECRET, title: SECRET, number: SECRET, type: SECRET, reason: SECRET };
    const ids = await writeAll(
      [
        'workforce.medical.created',
        'workforce.document.created',
        'emergency_contact.added',
        'safety_event.person_changed',
        'safety_event.witness_changed',
        'comment.edited',
        'not.registered',
      ].map((action) => ({ action, oldValue: values, newValue: values })),
    );
    for (const id of ids) {
      expect((await open(admin.client, id)).body.data).toMatchObject({ hidden: true, values: [] });
    }
    await openAll(ids);
  });

  it('shows safe fields before and after, the others only as changed', async () => {
    const id = await write({
      action: 'workforce.member.updated',
      oldValue: { employer: 'Al-Futtaim', nationality: 'EG' },
      newValue: { employer: 'Saudi Binladin', nationality: 'SA' },
    });
    const { data } = (await open(auditor.client, id)).body;
    expect(data).toMatchObject({ hidden: false, truncated: false, cut: null });
    expect(data.values).toEqual([
      { key: 'employer', before: 'Al-Futtaim', after: 'Saudi Binladin', masked: false },
      { key: 'nationality', before: null, after: null, masked: true },
    ]);
  });

  it('names people of the company in place of their ids, and no one else', async () => {
    const stranger = await seedUser(harness.env, { companyId: null });
    const id = await write({
      action: 'action.owner_changed',
      oldValue: { ownerId: stranger.id },
      newValue: { ownerId: admin.account.id },
    });
    const { values } = (await open(auditor.client, id)).body.data;
    expect(JSON.stringify(values)).not.toContain(stranger.id);
    const known = await write({
      action: 'action.owner_changed',
      newValue: { ownerId: admin.account.id },
    });
    expect((await open(auditor.client, known)).body.data.values).toEqual([
      { key: 'ownerId', before: null, after: 'Test User', masked: false },
    ]);
  });

  it('gives the beginning of a cut value only for open actions', async () => {
    const cut = { _truncated: true, preview: '{"name":"Beginning' };
    const openId = await write({ action: 'role.permissions.changed', newValue: cut });
    const fields = await write({ action: 'project.updated', newValue: cut });
    expect((await open(admin.client, openId)).body.data).toMatchObject({
      truncated: true,
      cut: '{"name":"Beginning',
    });
    expect((await open(admin.client, fields)).body.data).toMatchObject({
      truncated: true,
      cut: null,
      values: [],
    });
  });

  it('names a former user as former', async () => {
    const leaver = await helpers.signedIn(company, 'worker');
    const id = await write({ action: 'place.created', actor: leaver.account.id });
    const archived = await admin.client.call('POST', `/users/${leaver.account.id}/archive`, {
      body: { reason: 'Left the company', expectedStatus: 'active' },
    });
    expect(archived.status).toBe(200);
    expect((await open(auditor.client, id)).body.data.actor).toMatchObject({
      name: 'Test User',
      former: true,
    });
  });

  it('gives number and link of a record the reader may open now', async () => {
    const project = await helpers.createProject(admin.client);
    const { items } = (await list(admin.client, `?entity=project:${project.id}`)).body.data;
    expect(items[0]).toMatchObject({
      action: 'project.created',
      record: { label: project.code, route: `/projects/${project.id}` },
      project: { code: project.code },
    });
  });
});

describe('PLT-47 the platform', () => {
  it('sees sign-ins and subscriptions of companies, and none of their work', async () => {
    const day = '2026-04-04';
    const at = dayAt(day);
    const seen = new Map<string, string>();
    for (const group of AUDIT_GROUPS) {
      const action = auditActionsOf(group)[0] ?? '';
      seen.set(group, await write({ action, at }));
    }
    const own = await write({ action: 'plan.prices_changed', companyId: null, at });
    const page = (await list(owner, on(day), '/platform/audit-log')).body.data;
    const allowed = PLATFORM_AUDIT_GROUPS.map((group) => seen.get(group) ?? '');
    expect(idsOf(page).sort()).toEqual([...allowed, own].sort());
    for (const [group, id] of seen) {
      expect((await open(owner, id, '/platform/audit-log')).status).toBe(
        PLATFORM_AUDIT_GROUPS.includes(group as never) ? 200 : 404,
      );
    }
    // Asking for a group it may not see changes nothing.
    expect(
      (await list(owner, `${on(day)}&group=permits`, '/platform/audit-log')).body.data.items,
    ).toEqual([]);
    const ofCompany = await list(owner, `${on(day)}&company=${company.id}`, '/platform/audit-log');
    expect(idsOf(ofCompany.body.data).sort()).toEqual([...allowed].sort());
  });

  it('finds the suspension of a company with its reason; the company sees no reason', async () => {
    const target = await helpers.company();
    const theirs = await helpers.signedIn(target, 'company_administrator');
    const reason = 'Stolen administrator account';
    await owner.call('POST', `/platform/companies/${target.id}/suspend`, {
      body: { reason, sendReason: false, confirmSlug: target.slug },
    });
    const { items } = (
      await list(owner, `?company=${target.id}&action=company.suspended`, '/platform/audit-log')
    ).body.data;
    expect(items).toHaveLength(1);
    const id = items[0]?.id ?? '';
    const entry = (await open(owner, id, '/platform/audit-log')).body.data;
    expect(entry.values).toContainEqual({ key: 'reason', before: null, after: reason, masked: false });

    await owner.call('POST', `/platform/companies/${target.id}/lift-suspension`, { body: {} });
    await theirs.client.login(theirs.account.email, theirs.account.password);
    const own = await open(theirs.client, id);
    expect(own.status).toBe(200);
    expect(JSON.stringify(own.body)).not.toContain(reason);
  });
});

describe('PLT-47 opening the page', () => {
  it('is recorded once per person and hour, with the filters', async () => {
    const reader = await helpers.signedIn(company, 'auditor');
    await list(reader.client, '?group=permits');
    await list(reader.client, '?group=actions');
    const { results } = await harness.env.DB.prepare(
      "SELECT new_value FROM audit_log WHERE action = 'audit.viewed' AND actor_user_id = ?",
    )
      .bind(reader.account.id)
      .all<{ new_value: string }>();
    expect(results).toHaveLength(1);
    expect(JSON.parse(results[0]?.new_value ?? '{}')).toMatchObject({ group: 'permits' });
  });
});
