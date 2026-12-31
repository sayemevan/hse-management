import {
  ACTIVITY_ACTIONS,
  type ActivityCenterEntryDto,
  type ActivityCenterOptionsDto,
  type ActivityCenterPageDto,
  type ActivityGroup,
  COMPANY_ROLES,
  groupActivity,
  PROJECT_ROLES,
  type TimelinePageDto,
  zonedDayStart,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { RoleCode } from '../../src/modules/identity';
import { rowHelpers } from '../support/rows';
import { day, must, type Person, refused, type Team, teamHelpers, today } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { team, createProject, giveProjectRole, signedIn, sql } = teamHelpers(() => harness);
const insert = rowHelpers(() => harness);

let t: Team;
let second: string;
let archived: string;
const COMPANY_ONLY = Object.entries(ACTIVITY_ACTIONS).flatMap(([action, group]) =>
  group === 'users' ? [action] : [],
);

const entry = (values: Record<string, unknown>) =>
  insert('activity_entry', {
    company_id: t.target.id,
    project_id: t.projectId,
    entity_type: 'place',
    entity_id: 'gone',
    actor_user_id: t.officer.id,
    snapshot: '{}',
    occurred_at: Date.now(),
    ...values,
  });
const page = async (who: Person, query = '') =>
  must(await who.client.call<ActivityCenterPageDto>('GET', `/activity${query}`));
async function all(who: Person, query: Record<string, string> = {}): Promise<ActivityCenterEntryDto[]> {
  const items: ActivityCenterEntryDto[] = [];
  let before: string | null = null;
  do {
    const text = new URLSearchParams({ ...query, limit: '100', ...(before ? { before } : {}) });
    const next: ActivityCenterPageDto = await page(who, `?${text.toString()}`);
    items.push(...next.items);
    before = next.nextBefore;
  } while (before);
  return items;
}
async function timeline(who: Person, projectId: string): Promise<string[] | null> {
  const ids: string[] = [];
  let before: string | null = null;
  do {
    const path: string = `/projects/${projectId}/timeline?limit=100${before ? `&before=${before}` : ''}`;
    const answer = await who.client.call<TimelinePageDto>('GET', path);
    if (answer.status !== 200) return null;
    ids.push(...answer.body.data.items.map((item) => item.id));
    before = answer.body.data.nextBefore;
  } while (before);
  return ids;
}
const idsOf = (items: ActivityCenterEntryDto[]) => items.map((item) => item.id);

beforeAll(async () => {
  harness = await startIntegrationEnv();
  t = await team();
  second = (await createProject(t.admin.client)).id;
  archived = (await createProject(t.admin.client)).id;
  // Every kind of entry on two projects, all in the same millisecond, and one without a project:
  // drafts and personal history.
  const at = Date.now();
  for (const action of Object.keys(ACTIVITY_ACTIONS))
    if (!COMPANY_ONLY.includes(action))
      for (const project_id of [t.projectId, second, null])
        await entry({ action, project_id, occurred_at: at });
  await entry({ action: 'place.created', project_id: archived });
  await sql("UPDATE project SET status = 'archived' WHERE id = ?", archived);
});
afterAll(async () => {
  await harness.dispose();
});

describe('US-119 what a reader finds', () => {
  it('on one project exactly its timeline, for each of the 13 roles', async () => {
    const roles = [...new Set<string>([...COMPANY_ROLES, ...PROJECT_ROLES])];
    expect(roles).toHaveLength(13);
    for (const role of roles as RoleCode[]) {
      const { account, client } = await signedIn(t.target, role);
      if ((PROJECT_ROLES as readonly string[]).includes(role))
        await giveProjectRole(account.id, t.target, t.projectId, role);
      const who = { id: account.id, client };
      const its = (await timeline(who, t.projectId)) ?? [];
      expect(idsOf(await all(who, { project: t.projectId })), role).toEqual(its);

      // Everything together: the timelines, nothing else without a project but users' entries.
      const both = [...its, ...((await timeline(who, second)) ?? [])].sort();
      const everything = await all(who);
      expect(idsOf(everything.filter((item) => item.project)).sort(), role).toEqual(both);
      const others = everything.filter((item) => !item.project);
      expect(others.every((item) => COMPANY_ONLY.includes(item.action)), role).toBe(true);
      const options = must(await client.call<ActivityCenterOptionsDto>('GET', '/activity/options'));
      expect(options.groups.length > 0, role).toBe(its.length + others.length > 0);
      expect(new Set(everything.map((item) => item.group)), role).toEqual(
        new Set(options.groups.filter((group) => group !== 'users' || others.length > 0)),
      );
    }
  }, 60_000);

  it('follows different roles on two projects', async () => {
    const { account, client } = await signedIn(t.target, 'worker');
    await giveProjectRole(account.id, t.target, t.projectId, 'project_manager');
    await giveProjectRole(account.id, t.target, second, 'safety_officer');
    const who = { id: account.id, client };
    const found = await all(who);
    const expected = [
      ...((await timeline(who, t.projectId)) ?? []),
      ...((await timeline(who, second)) ?? []),
    ];
    expect(expected.length).toBeGreaterThan(0);
    expect(idsOf(found).sort()).toEqual(expected.sort());
    await sql(
      'UPDATE user_role SET valid_until = ? WHERE user_id = ? AND project_id = ?',
      Date.now() - 1000, account.id, second,
    );
    expect((await all(who)).some((item) => item.project?.id === second)).toBe(false);
  });

  it('documents of a project only with the right there, never restricted ones', async () => {
    must(await t.admin.client.call('GET', '/document-settings/categories'));
    const category = await harness.env.DB.prepare(
      'SELECT id FROM document_category WHERE company_id = ? LIMIT 1',
    )
      .bind(t.target.id)
      .first<{ id: string }>();
    const file = async (project_id: string, access: string) => {
      const id = await insert('document', {
        company_id: t.target.id,
        project_id,
        access,
        category_id: category?.id,
        title: 'Method statement',
        number: Math.floor(Math.random() * 1e6),
      });
      return entry({ action: 'document.created', entity_type: 'document', entity_id: id, project_id });
    };
    const open = await file(t.projectId, 'project');
    const secret = await file(t.projectId, 'restricted');
    const found = idsOf(await all(t.admin, { group: 'documents' }));
    expect(found).toContain(open);
    expect(found).not.toContain(secret);
    expect(
      (await all(t.officer, { group: 'documents' })).every((item) => item.project?.id === t.projectId),
    ).toBe(true);
  });

  it('archived projects only when one is chosen', async () => {
    expect((await all(t.admin)).some((item) => item.project?.id === archived)).toBe(false);
    expect((await all(t.admin, { project: archived })).length).toBeGreaterThan(0);
    const options = must(
      await t.admin.client.call<ActivityCenterOptionsDto>('GET', '/activity/options'),
    );
    expect(options.projects.find((project) => project.id === archived)?.archived).toBe(true);
  });

  it('nothing of a project or a company that is not theirs', async () => {
    expect((await page(t.officer, `?project=${second}`)).items).toEqual([]);
    const other = await team();
    expect((await page(other.admin, `?project=${t.projectId}`)).items).toEqual([]);
    expect((await all(other.admin)).some((item) => item.project?.id === t.projectId)).toBe(false);
  });
});

describe('US-119 filters and pages', () => {
  it('group, person and period, in whole days of the company', async () => {
    const midnight = zonedDayStart(day(-3), 'Asia/Riyadh');
    const first = await entry({ action: 'place.created', actor_user_id: t.pm.id, occurred_at: midnight });
    const before = await entry({ action: 'place.created', actor_user_id: t.pm.id, occurred_at: midnight - 1 });
    const one = { person: t.pm.id, from: day(-3), to: day(-3) };
    expect(idsOf(await all(t.admin, one))).toEqual([first]);
    expect(idsOf(await all(t.admin, { ...one, group: 'permits' }))).toEqual([]);
    expect(idsOf(await all(t.admin, { person: t.pm.id, to: day(-4) }))).toEqual([before]);
  });

  it('every entry once, also when many share a millisecond', async () => {
    const seen: string[] = [];
    let before: string | null = null;
    do {
      const next: ActivityCenterPageDto = await page(t.admin, before ? `?before=${before}` : '');
      expect(next.items.length).toBeLessThanOrEqual(25);
      seen.push(...idsOf(next.items));
      before = next.nextBefore;
    } while (before);
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual(idsOf(await all(t.admin)).sort());
  });

  it('refuses more than 366 days', async () => {
    const call = (from: string) => t.admin.client.call('GET', `/activity?from=${from}&to=${today()}`);
    refused(await call(day(-366)), 422, 'VALIDATION_FAILED');
    expect((await call(day(-365))).status).toBe(200);
  });

  it('puts one person and one record within ten minutes together', () => {
    const at = 1_000_000_000;
    const item = (record: string, actorId: string | null, minutes: number) => ({
      record,
      actorId,
      occurredAt: at - minutes * 60_000,
    });
    const items = [
      item('permit:1', 'a', 0),
      item('permit:1', 'a', 10),
      item('permit:1', 'a', 11),
      item('permit:1', 'b', 11),
      item('permit:2', 'b', 12),
      item('permit:2', null, 12),
      item('permit:2', null, 12),
    ];
    expect(groupActivity(items).map((group) => group.length)).toEqual([2, 1, 1, 1, 1, 1]);
    expect(groupActivity(items).flat()).toEqual(items);
  });
});

describe('US-119 entries about users', () => {
  const users = (who: Person) => all(who, { group: 'users' satisfies ActivityGroup });

  it('invited, suspended, reactivated, archived, restored: without the reason, with users.view', async () => {
    const invited = must(
      await t.admin.client.call<{ id: string }>('POST', '/users/invitations', {
        body: { fullName: 'Huda Salem', email: `huda-${crypto.randomUUID()}@example.test`, roleCode: 'worker', language: 'en' },
      }),
      201,
    );
    const { account } = await signedIn(t.target, 'worker');
    const act = async (path: string, expectedStatus: string) =>
      must(
        await t.admin.client.call('POST', `/users/${account.id}/${path}`, {
          body: { expectedStatus, reason: 'Secret reason text' },
        }),
      );
    await act('suspend', 'active');
    await act('reactivate', 'suspended');
    await act('archive', 'active');
    await act('restore', 'archived');

    const found = await users(t.admin);
    expect(found.filter((item) => item.record === `user:${account.id}`).map((item) => item.action)).toEqual([
      'user.restored', 'user.archived', 'user.reactivated', 'user.suspended',
    ]);
    const invitation = found.find((item) => item.record === `user:${invited.id}`);
    expect(invitation).toMatchObject({
      action: 'user.invited',
      project: null,
      href: `/settings/users/${invited.id}`,
      snapshot: { memberName: 'Huda Salem', roleCode: 'worker' },
    });
    expect(JSON.stringify(found)).not.toContain('Secret reason');
    expect(await users(t.worker)).toEqual([]);
  });

  it('entries cannot be changed', async () => {
    const id = await entry({ action: 'place.created' });
    await expect(sql('UPDATE activity_entry SET action = ? WHERE id = ?', 'place.moved', id)).rejects.toThrow();
    await expect(sql('DELETE FROM activity_entry WHERE id = ?', id)).rejects.toThrow();
  });
});
