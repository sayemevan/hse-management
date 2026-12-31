import {
  COMPANY_ROLES,
  defaultPermissionsOf,
  generateId,
  permissionDefinition,
  type RoleDetailDto,
  type RoleHistoryPageDto,
  type RoleHolderDto,
  type RoleSummaryDto,
  type UserDetailDto,
  type UserDeviceDto,
  type UserListItemDto,
  type UserOpenWorkDto,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TestClient } from '../support/http';
import { tokenFrom } from '../support/mailbox';
import { projectHelpers } from '../support/projects';
import { type SeededCompany, type SeededUser, seedUser } from '../support/seed';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const helpers = projectHelpers(() => harness);
let company: SeededCompany;
let admin: { account: SeededUser; client: TestClient };

beforeAll(async () => {
  harness = await startIntegrationEnv();
  company = await helpers.company();
  admin = await helpers.signedIn(company, 'company_administrator');
});
afterAll(async () => {
  await harness.dispose();
});

const REASON = 'Lost the phone with the app';
const NEW_PASSWORD = 'Fresh-Reset-Pass-3';

const detail = (id: string, client = admin.client) =>
  client.call<UserDetailDto>('GET', `/users/${id}`);
const act = (id: string, path: string, body?: unknown, client = admin.client) =>
  client.call<UserDetailDto>('POST', `/users/${id}/${path}`, body === undefined ? {} : { body });
const suspend = (id: string, client = admin.client) =>
  act(id, 'suspend', { reason: REASON, expectedStatus: 'active' }, client);
const archive = (id: string, expectedStatus = 'active', client = admin.client) =>
  act(id, 'archive', { reason: 'Left the company', expectedStatus }, client);

async function audits(entityId: string, action: string) {
  const { results } = await harness.env.DB.prepare(
    'SELECT actor_user_id, old_value, new_value FROM audit_log WHERE entity_id = ? AND action = ?',
  )
    .bind(entityId, action)
    .all<{ actor_user_id: string; old_value: string | null; new_value: string | null }>();
  return results.map((row) => ({
    actor: row.actor_user_id,
    newValue: JSON.parse(row.new_value ?? '{}') as Record<string, unknown>,
  }));
}

describe('US-082 suspend and reactivate', () => {
  it('ends access at once: sessions, new sign-ins and open links', async () => {
    const { account, client } = await helpers.signedIn(company, 'safety_officer');
    await client.call('POST', '/auth/forgot-password', { body: { email: account.email } });
    const link = tokenFrom((await harness.mailbox.deliver()).find((m) => m.to === account.email));

    const result = await suspend(account.id);
    expect(result.status).toBe(200);
    expect(result.body.data).toMatchObject({
      status: 'suspended',
      statusReason: REASON,
      statusChangedByName: 'Test User',
      actions: ['edit', 'reactivate', 'archive'],
    });

    expect((await client.call('GET', '/auth/me')).status).toBe(401);
    expect((await client.call('POST', '/auth/refresh')).status).toBe(401);
    expect((await client.login(account.email, account.password)).status).not.toBe(200);
    const reset = await client.call('POST', '/auth/reset-password', {
      body: { token: link, password: NEW_PASSWORD },
    });
    expect(reset.status).toBeGreaterThanOrEqual(400);

    const [entry] = await audits(account.id, 'user.suspended');
    expect(entry).toMatchObject({
      actor: admin.account.id,
      newValue: { status: 'suspended', reason: REASON, sessionsEnded: 1 },
    });
  });

  it('gives access back with the same password and roles', async () => {
    const account = await seedUser(harness.env, {
      companyId: company.id,
      failedLoginCount: 4,
    });
    await suspend(account.id);
    const back = await act(account.id, 'reactivate', { expectedStatus: 'suspended' });
    expect(back.body.data).toMatchObject({ status: 'active', companyRole: 'safety_officer' });
    const client = new TestClient(harness.env, company.host);
    expect((await client.login(account.email, account.password)).status).toBe(200);
  });

  it('refuses a status that changed meanwhile, and says which it is now', async () => {
    const account = await seedUser(harness.env, { companyId: company.id });
    await suspend(account.id);
    const again = await suspend(account.id);
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({
      code: 'USER_STATUS_CONFLICT',
      params: { status: 'suspended' },
    });
  });

  it('needs a reason of 3 characters', async () => {
    const account = await seedUser(harness.env, { companyId: company.id });
    const result = await act(account.id, 'suspend', { reason: ' x ', expectedStatus: 'active' });
    expect(result.status).toBe(422);
  });

  it('refuses oneself, users of another company and roles without the right', async () => {
    const self = await suspend(admin.account.id);
    expect(self.body.error.code).toBe('CANNOT_ACT_ON_SELF');

    const other = await helpers.company();
    const stranger = await seedUser(harness.env, { companyId: other.id });
    expect((await suspend(stranger.id)).status).toBe(404);

    const director = await helpers.signedIn(company, 'hse_director');
    const target = await seedUser(harness.env, { companyId: company.id });
    expect((await suspend(target.id, director.client)).status).toBe(403);
  });
});

describe('users of another company', () => {
  it('do not exist for any of the new routes', async () => {
    const other = await helpers.company();
    const stranger = await helpers.signedIn(other, 'safety_officer');
    const { id } = stranger.account;
    const ended = { reason: REASON, expectedStatus: 'active' };
    const requests: [string, string, unknown?][] = [
      ['GET', ''],
      ['PATCH', '', { fullName: 'Somebody Else', phone: null }],
      ['GET', '/open-work'],
      ['POST', '/suspend', ended],
      ['POST', '/reactivate', { expectedStatus: 'suspended' }],
      ['POST', '/archive', ended],
      ['POST', '/restore', { expectedStatus: 'archived' }],
      ['POST', '/unlock'],
      ['POST', '/password-reset', { blockCurrent: true }],
      ['GET', '/sessions'],
      ['DELETE', '/sessions'],
      ['DELETE', `/sessions/${generateId()}`],
    ];
    for (const [method, path, body] of requests) {
      const result = await admin.client.call(
        method,
        `/users/${id}${path}`,
        body === undefined ? {} : { body },
      );
      expect(result.status, `${method} ${path}`).toBe(404);
    }
    // Untouched: still signed in.
    expect((await stranger.client.call('GET', '/auth/me')).status).toBe(200);
  });
});

describe('US-082 last administrator (T-176) and rights (T-177)', () => {
  it('two administrators who suspend each other in the same second: one stays', async () => {
    const own = await helpers.company();
    const a = await helpers.signedIn(own, 'company_administrator');
    const b = await helpers.signedIn(own, 'company_administrator');
    const results = await Promise.all([
      suspend(b.account.id, a.client),
      suspend(a.account.id, b.client),
    ]);
    expect(results.filter((result) => result.status === 200)).toHaveLength(1);
    const left = await harness.env.DB.prepare(
      "SELECT count(*) AS n FROM user WHERE company_id = ? AND status = 'active'",
    )
      .bind(own.id)
      .first<{ n: number }>();
    expect(left?.n).toBe(1);
  });

  it('a role with the permission cannot act on somebody with more rights', async () => {
    const own = await helpers.company();
    const boss = await helpers.signedIn(own, 'company_administrator');
    const role = await boss.client.call<RoleDetailDto>('GET', '/roles/hse_director');
    const granted = role.body.data.permissions.filter((p) => p.granted).map((p) => p.code);
    const saved = await boss.client.call('PUT', '/roles/hse_director/permissions', {
      body: {
        version: role.body.data.version,
        granted: [...granted, 'users.status.change', 'users.access.reset'],
      },
    });
    expect(saved.status).toBe(200);

    const director = await helpers.signedIn(own, 'hse_director');
    const refused = await suspend(boss.account.id, director.client);
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('USER_HAS_MORE_RIGHTS');
    expect((await detail(boss.account.id, director.client)).body.data.actions).toEqual([]);

    const officer = await seedUser(harness.env, { companyId: own.id });
    expect((await suspend(officer.id, director.client)).status).toBe(200);
  });

  it('for each of the 13 roles, alone and with the permission added: exactly the allowed targets', async () => {
    const own = await helpers.company();
    const boss = await helpers.signedIn(own, 'company_administrator');
    const targets = new Map<string, SeededUser>();
    for (const role of COMPANY_ROLES) {
      targets.set(role, await seedUser(harness.env, { companyId: own.id, role }));
    }
    const companyRights = (role: string) =>
      defaultPermissionsOf(role).filter((code) => permissionDefinition(code)?.scope === 'company');
    expect(COMPANY_ROLES).toHaveLength(13);

    for (const role of COMPANY_ROLES) {
      const { client } = await helpers.signedIn(own, role);
      const seen = async () => {
        const allowed: string[] = [];
        for (const [name, target] of targets) {
          // The database's answer to a real request, not only the buttons.
          const result = await act(
            target.id,
            'reactivate',
            { expectedStatus: 'suspended' },
            client,
          );
          if (result.status === 409) allowed.push(name);
          else expect(result.status, `${role} → ${name}`).toBe(403);
        }
        return allowed;
      };
      if (role === 'company_administrator') {
        expect(await seen()).toEqual([...COMPANY_ROLES]);
        continue;
      }
      expect(await seen(), role).toEqual([]);

      const page = await boss.client.call<RoleDetailDto>('GET', `/roles/${role}`);
      const granted = page.body.data.permissions.filter((p) => p.granted).map((p) => p.code);
      const saved = await boss.client.call('PUT', `/roles/${role}/permissions`, {
        body: { version: page.body.data.version, granted: [...granted, 'users.status.change'] },
      });
      expect(saved.status, role).toBe(200);
      const mine = new Set([...companyRights(role), 'users.status.change']);
      // The roles changed earlier in this loop have the added permission too; everybody asking has it.
      const expected = COMPANY_ROLES.filter(
        (name) =>
          name !== 'company_administrator' && companyRights(name).every((code) => mine.has(code)),
      );
      expect(await seen(), `${role} with the permission`).toEqual(expected);
    }
  }, 60_000);

  it('says when the last administrator is the reason', async () => {
    const own = await helpers.company();
    const boss = await helpers.signedIn(own, 'company_administrator');
    const second = await helpers.signedIn(own, 'company_administrator');
    await suspend(second.account.id, boss.client);
    // The database decides, whoever asks: the only one left can't leave the role either.
    const role = await boss.client.call('PUT', `/users/${boss.account.id}/company-role`, {
      body: { roleCode: 'hse_manager' },
    });
    expect(role.body.error.code).toBe('LAST_ADMINISTRATOR');
  });
});

describe('US-082 archive and restore', () => {
  it('ends project roles, frees the address and keeps the name', async () => {
    const { account, client } = await helpers.signedIn(company, 'site_engineer');
    const project = await helpers.createProject(admin.client);
    await helpers.giveProjectRole(account.id, company, project.id, 'site_engineer');

    const result = await archive(account.id);
    expect(result.status).toBe(200);
    expect(result.body.data).toMatchObject({
      status: 'archived',
      email: account.email,
      projectRoles: [],
      actions: ['restore'],
    });
    expect(result.body.data.pastProjectRoles).toHaveLength(1);
    expect((await client.call('GET', '/auth/me')).status).toBe(401);
    expect(await audits(account.id, 'user.project_role.removed')).toHaveLength(1);
    expect((await audits(account.id, 'user.archived'))[0]?.newValue).toMatchObject({
      sessionsEnded: 1,
      projectRolesEnded: 1,
    });

    const invited = await admin.client.call('POST', '/users/invitations', {
      body: { email: account.email, fullName: 'Somebody Else', roleCode: 'worker', language: 'en' },
    });
    expect(invited.status).toBe(201);
    const taken = await act(account.id, 'restore', { expectedStatus: 'archived' });
    expect(taken.body.error.code).toBe('EMAIL_TAKEN_SINCE');
  });

  it('restores with the company role; the old password stays dead', async () => {
    const account = await seedUser(harness.env, { companyId: company.id });
    await archive(account.id);
    const back = await act(account.id, 'restore', { expectedStatus: 'archived' });
    expect(back.body.data).toMatchObject({
      status: 'active',
      email: account.email,
      companyRole: 'safety_officer',
    });
    const client = new TestClient(harness.env, company.host);
    expect((await client.login(account.email, account.password)).status).not.toBe(200);
    const token = tokenFrom((await harness.mailbox.deliver()).find((m) => m.to === account.email));
    expect(
      (
        await client.call('POST', '/auth/reset-password', {
          body: { token, password: NEW_PASSWORD },
        })
      ).status,
    ).toBeLessThan(300);
    expect((await client.login(account.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('needs a free seat', async () => {
    const small = await helpers.company('basic');
    const boss = await helpers.signedIn(small, 'company_administrator');
    const leaver = await seedUser(harness.env, { companyId: small.id });
    await archive(leaver.id, 'active', boss.client);
    const limit = await harness.env.DB.prepare(
      "SELECT max_users AS n FROM plan WHERE code = 'basic'",
    ).first<{ n: number }>();
    for (let seat = 1; seat < (limit?.n ?? 0); seat += 1) {
      await seedUser(harness.env, { companyId: small.id });
    }
    const refused = await act(leaver.id, 'restore', { expectedStatus: 'archived' }, boss.client);
    expect(refused.body.error.code).toBe('PLAN_LIMIT_REACHED');
  });
});

describe('US-082 list, details and open work', () => {
  it('filters by status, role and project', async () => {
    const own = await helpers.company();
    const boss = await helpers.signedIn(own, 'company_administrator');
    const project = await helpers.createProject(boss.client);
    const gone = await seedUser(harness.env, { companyId: own.id });
    const paused = await seedUser(harness.env, { companyId: own.id });
    const onProject = await seedUser(harness.env, {
      companyId: own.id,
      role: 'supervisor',
      lockedUntil: Date.now() + 600_000,
    });
    await helpers.giveProjectRole(onProject.id, own, project.id, 'supervisor');
    await archive(gone.id, 'active', boss.client);
    await suspend(paused.id, boss.client);

    const ids = async (query: string) =>
      (
        await boss.client.call<UserListItemDto[]>('GET', `/users${query}`)
      ).body.data.map((user) => user.id);
    expect((await ids('')).sort()).toEqual([boss.account.id, paused.id, onProject.id].sort());
    expect(await ids('?status=archived')).toEqual([gone.id]);
    expect(await ids('?status=suspended')).toEqual([paused.id]);
    expect(await ids('?role=supervisor')).toEqual([onProject.id]);
    expect(await ids(`?project=${project.id}`)).toEqual([onProject.id]);

    const list = await boss.client.call<UserListItemDto[]>('GET', '/users?role=supervisor');
    expect(list.body.data[0]?.lockedUntil).toBeGreaterThan(Date.now());
    const director = await helpers.signedIn(own, 'hse_director');
    const hidden = await director.client.call<UserListItemDto[]>('GET', '/users?role=supervisor');
    expect(hidden.body.data[0]?.lockedUntil).toBeNull();
  });

  it('corrects name and phone, never the address', async () => {
    const account = await seedUser(harness.env, { companyId: company.id });
    const saved = await admin.client.call<UserDetailDto>('PATCH', `/users/${account.id}`, {
      body: { fullName: 'Sara Ahmed', phone: '0501234567', email: 'other@example.com' },
    });
    expect(saved.body.data).toMatchObject({
      fullName: 'Sara Ahmed',
      phone: '+966501234567',
      email: account.email,
    });
    expect(await audits(account.id, 'user.details.updated')).toHaveLength(1);
  });

  it('counts the open work by project', async () => {
    const { account, client } = await helpers.signedIn(company, 'hse_manager');
    const project = await helpers.createProject(admin.client);
    await helpers.giveProjectRole(account.id, company, project.id, 'hse_manager');
    const created = await client.call('POST', `/projects/${project.id}/actions`, {
      body: {
        title: 'Repair the guard rail',
        dueOn: '2027-06-01',
        priority: 'high',
        category: 'safety',
        type: 'corrective',
        ownerId: account.id,
      },
    });
    const work = await admin.client.call<UserOpenWorkDto>('GET', `/users/${account.id}/open-work`);
    expect(work.status).toBe(200);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(work.body.data).toMatchObject({
      actions: { total: 1, projects: [{ code: project.code, count: 1 }] },
      inspections: { total: 0 },
      investigations: { total: 0 },
    });
  });

  it('works in a read-only company, except restoring and editing (O-360)', async () => {
    const own = await helpers.company();
    const boss = await helpers.signedIn(own, 'company_administrator');
    const account = await seedUser(harness.env, { companyId: own.id });
    await helpers.makeReadOnly(own);
    expect((await suspend(account.id, boss.client)).status).toBe(200);
    expect((await archive(account.id, 'suspended', boss.client)).status).toBe(200);
    const restore = await act(account.id, 'restore', { expectedStatus: 'archived' }, boss.client);
    expect(restore.status).toBe(403);
    const edit = await boss.client.call('PATCH', `/users/${account.id}`, {
      body: { fullName: 'Any Name' },
    });
    expect(edit.status).toBe(403);
  });
});

describe('US-115 unlock, reset and sign out', () => {
  it('unlocks; a lock that has ended counts as success', async () => {
    const account = await seedUser(harness.env, {
      companyId: company.id,
      failedLoginCount: 5,
      lockedUntil: Date.now() + 600_000,
    });
    expect((await detail(account.id)).body.data.actions).toContain('unlock');
    expect((await act(account.id, 'unlock')).status).toBe(204);
    expect((await act(account.id, 'unlock')).status).toBe(204);
    const client = new TestClient(harness.env, company.host);
    expect((await client.login(account.email, account.password)).status).toBe(200);
    expect(await audits(account.id, 'auth.account.unlocked')).toHaveLength(1);
  });

  it('sends a link; with the block the old password and the sessions are dead', async () => {
    const { account, client } = await helpers.signedIn(company, 'worker');
    const plain = await act(account.id, 'password-reset', { blockCurrent: false });
    expect(plain.status).toBe(202);
    expect(JSON.stringify(plain.body)).not.toContain(account.email);
    expect((await client.call('GET', '/auth/me')).status).toBe(200);

    await harness.mailbox.deliver();
    expect((await act(account.id, 'password-reset', { blockCurrent: true })).status).toBe(202);
    expect((await client.call('GET', '/auth/me')).status).toBe(401);
    expect((await client.login(account.email, account.password)).status).toBe(401);

    const token = tokenFrom((await harness.mailbox.deliver()).find((m) => m.to === account.email));
    await client.call('POST', '/auth/reset-password', { body: { token, password: NEW_PASSWORD } });
    expect((await client.login(account.email, NEW_PASSWORD)).status).toBe(200);
  });

  it("allows 5 links an hour, apart from the user's own 3", async () => {
    const account = await seedUser(harness.env, { companyId: company.id });
    for (let sent = 0; sent < 5; sent += 1) {
      expect((await act(account.id, 'password-reset', { blockCurrent: false })).status).toBe(202);
    }
    expect((await act(account.id, 'password-reset', { blockCurrent: false })).status).toBe(429);
    await harness.mailbox.deliver();
    const client = new TestClient(harness.env, company.host);
    await client.call('POST', '/auth/forgot-password', { body: { email: account.email } });
    expect((await harness.mailbox.deliver()).some((m) => m.to === account.email)).toBe(true);
  });

  it('lists devices without the address and signs them out', async () => {
    const { account, client } = await helpers.signedIn(company, 'worker');
    const second = new TestClient(harness.env, company.host);
    await second.login(account.email, account.password);
    const devices = await admin.client.call<UserDeviceDto[]>('GET', `/users/${account.id}/sessions`);
    expect(devices.body.data).toHaveLength(2);
    expect(Object.keys(devices.body.data[0] ?? {}).sort()).toEqual([
      'browser',
      'deviceLabel',
      'id',
      'lastActivityAt',
    ]);
    const one = devices.body.data[0]?.id ?? '';
    const path = `/users/${account.id}/sessions`;
    expect((await admin.client.call('DELETE', `${path}/${one}`)).status).toBe(204);
    expect((await admin.client.call('DELETE', path)).status).toBe(204);
    expect((await client.call('GET', '/auth/me')).status).toBe(401);
    expect((await second.call('GET', '/auth/me')).status).toBe(401);
    const stranger = await seedUser(harness.env, { companyId: company.id });
    const wrong = await admin.client.call('DELETE', `/users/${stranger.id}/sessions/${one}`);
    expect(wrong.status).toBe(404);
  });
});

describe('US-083 and US-084 role page', () => {
  it('lists the holders; the active people equal the number on the roles list', async () => {
    const own = await helpers.company();
    const boss = await helpers.signedIn(own, 'company_administrator');
    const one = await helpers.createProject(boss.client);
    const two = await helpers.createProject(boss.client);
    const officer = await seedUser(harness.env, { companyId: own.id, role: 'worker' });
    await helpers.giveProjectRole(officer.id, own, one.id, 'safety_officer');
    await helpers.giveProjectRole(officer.id, own, two.id, 'safety_officer', {
      until: Date.now() + 5 * 86_400_000,
    });
    const paused = await seedUser(harness.env, { companyId: own.id });
    await suspend(paused.id, boss.client);
    const gone = await seedUser(harness.env, { companyId: own.id });
    await archive(gone.id, 'active', boss.client);

    const path = '/roles/safety_officer/holders';
    const holders = await boss.client.call<RoleHolderDto[]>('GET', `${path}?ending=true`);
    expect(holders.body.data).toHaveLength(3);
    expect(holders.body.data[0]?.project?.id).toBe(two.id);
    const people = new Set(
      holders.body.data.filter((row) => row.status === 'active').map((row) => row.userId),
    );
    const roles = await boss.client.call<RoleSummaryDto[]>('GET', '/roles');
    expect(roles.body.data.find((role) => role.code === 'safety_officer')?.userCount).toBe(
      people.size,
    );
    const onOne = await boss.client.call<RoleHolderDto[]>('GET', `${path}?project=${one.id}`);
    expect(onOne.body.data.map((row) => row.userId)).toEqual([officer.id]);
    expect((await boss.client.call('GET', '/roles/wizard/holders')).status).toBe(404);
  });

  it('shows each change of permissions with its difference, by page', async () => {
    const own = await helpers.company();
    const boss = await helpers.signedIn(own, 'company_administrator');
    const path = '/roles/worker';
    const read = async () => (await boss.client.call<RoleDetailDto>('GET', path)).body.data;
    const base = (await read()).permissions.filter((p) => p.granted).map((p) => p.code);
    for (let change = 0; change < 27; change += 1) {
      const granted = change % 2 === 0 ? [...base, 'roles.view'] : base;
      const saved = await boss.client.call('PUT', `${path}/permissions`, {
        body: { version: (await read()).version, granted },
      });
      expect(saved.status).toBe(200);
    }
    const first = await boss.client.call<RoleHistoryPageDto>('GET', `${path}/history`);
    expect(first.body.data.items).toHaveLength(25);
    expect(first.body.data.items[0]).toMatchObject({
      actorName: 'Test User',
      added: ['roles.view'],
      removed: [],
      reset: false,
    });
    const next = await boss.client.call<RoleHistoryPageDto>(
      'GET',
      `${path}/history?before=${first.body.data.nextBefore ?? ''}`,
    );
    expect(next.body.data.items).toHaveLength(2);
    expect(next.body.data.nextBefore).toBeNull();
    const elsewhere = await admin.client.call<RoleHistoryPageDto>('GET', `${path}/history`);
    expect(elsewhere.body.data.items).toHaveLength(0);
  });
});
