import {
  type NotificationPageDto,
  type NotificationParams,
  type NotificationPreferenceDto,
  type NotificationProjectDto,
  type NotificationType,
  type SafetySettingsDto,
} from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '../../src/database/client';
import { UnitOfWork } from '../../src/database/unit-of-work';
import { notificationEmailJob } from '../../src/modules/notifications';
import { summaryMoment } from '../../src/modules/notifications/notification-email.service';
import { NotificationService } from '../../src/platform/notification';
import type { SeededUser } from '../support/seed';
import { must, refused, teamHelpers } from '../support/team';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
const { company, signedIn, createProject, giveProjectRole, makeReadOnly, jobContext, sql } =
  teamHelpers(() => harness);

beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Sunday, 3 January 2027, 11:00 in Riyadh; the next summaries leave on Monday at 06:15. */
const NOW = Date.UTC(2027, 0, 3, 8, 0);
const MONDAY = Date.UTC(2027, 0, 4, 3, 15);

async function scene() {
  const target = await company();
  const { client: admin } = await signedIn(target, 'company_administrator');
  const project = await createProject(admin, { name: 'Riyadh Metro' });
  const { account, client } = await signedIn(target, 'safety_officer');
  await giveProjectRole(account.id, target, project.id, 'safety_officer');
  const notify = async (
    type: NotificationType,
    at = NOW,
    params: NotificationParams = {},
    to: SeededUser = account,
  ) => {
    const db = createDatabase(harness.env.DB);
    await new UnitOfWork(db)
      .add(
        ...new NotificationService(db, () => at).entries({
          type,
          companyId: target.id,
          projectId: project.id,
          entityType: 'project',
          entityId: project.id,
          actorUserId: null,
          params: {
            projectCode: project.code,
            projectName: project.name,
            dueOn: '2027-01-02',
            ...params,
          },
          recipients: [to.id],
        }),
      )
      .commit();
  };
  const choose = async (items: Record<string, unknown>[]) =>
    must(
      await client.call<NotificationPreferenceDto[]>('PUT', '/me/notification-preferences', {
        body: { items },
      }),
    );
  return { target, admin, project, account, client, notify, choose };
}
type Scene = Awaited<ReturnType<typeof scene>>;

const run = async (at: number) => {
  const result = await notificationEmailJob.run(jobContext(() => at));
  expect(result.failed).toBe(0);
  return harness.mailbox.deliver();
};
const mine = async (s: Scene, at: number) =>
  (await run(at)).filter((email) => email.to === s.account.email);
const states = async (s: Scene) =>
  (
    await harness.env.DB.prepare(
      'SELECT email_state AS state FROM notification WHERE recipient_user_id = ? ORDER BY created_at, id',
    )
      .bind(s.account.id)
      .all<{ state: string }>()
  ).results.map((row) => row.state);
const items = async (s: Scene, query = '') =>
  must(await s.client.call<NotificationPageDto>('GET', `/notifications${query}`)).items;

describe('US-072 summaries', () => {
  it('knows the last moment summaries were due', () => {
    expect(summaryMoment(MONDAY)).toEqual({ at: MONDAY, day: '2027-01-04' });
    expect(summaryMoment(MONDAY - 1).day).toBe('2027-01-03');
  });

  it('collects reminders for one summary a day, and never sends twice', async () => {
    const s = await scene();
    await s.notify('project.end_date_passed');
    expect(await mine(s, NOW + MIN)).toEqual([]);
    expect(await states(s)).toEqual(['for_summary']);
    expect(await mine(s, MONDAY - MIN)).toEqual([]);

    const [email, ...rest] = await mine(s, MONDAY);
    expect(rest).toEqual([]);
    expect(email?.subject).toBe('Your summary for Monday, 4 January: 1 reminder');
    expect(email?.text).toContain('Reminders (1)');
    expect(email?.text).toContain(s.project.code);
    expect(email?.text).toMatch(/\/notifications\/open\/[0-9a-f-]{36}/);
    expect(email?.text).toContain('/profile/notifications');
    expect(email?.html).toContain('<span dir="ltr">');
    expect(email?.html).not.toMatch(/[\u2066-\u2069]/);
    expect(email?.from).toMatch(/^"Company co-[^"]*" <test@localhost>$/);
    expect(await states(s)).toEqual(['sent']);
    expect(await mine(s, MONDAY + 15 * MIN)).toEqual([]);
    expect(await mine(s, MONDAY + 24 * HOUR)).toEqual([]);

    // Later the same day: the next morning.
    await s.notify('project.end_date_passed', MONDAY + HOUR);
    expect(await mine(s, MONDAY + 2 * HOUR)).toEqual([]);
    expect(await mine(s, MONDAY + 24 * HOUR)).toHaveLength(1);
  });

  it('two runs at the same moment send one email', async () => {
    const s = await scene();
    await s.notify('project.end_date_passed');
    await Promise.all([1, 2].map(() => notificationEmailJob.run(jobContext(() => MONDAY))));
    const sent = await harness.mailbox.deliver();
    expect(sent.filter((email) => email.to === s.account.email)).toHaveLength(1);
  });

  it('shows ten lines per category, then how many more', async () => {
    const s = await scene();
    for (let index = 0; index < 12; index += 1)
      await s.notify('project.end_date_passed', NOW + index);
    const [email] = await mine(s, MONDAY);
    expect(email?.text).toContain('Reminders (12)');
    expect(email?.text).toContain('and 2 more');
    expect(email?.text.match(/\/notifications\/open\//g)).toHaveLength(10);
  });

  it('is written in the language of the reader', async () => {
    const s = await scene();
    await sql(`UPDATE user SET preferred_language = 'ar' WHERE id = ?`, s.account.id);
    await s.notify('project.end_date_passed');
    const [email] = await mine(s, MONDAY);
    expect(email?.subject).toMatch(/^ملخصك ليوم الاثنين، 4 يناير: /);
    expect(email?.html).toContain('dir="rtl"');
  });
});

describe('US-072 emails at once', () => {
  const instant = [{ category: 'reminders', email: 'instant' }];

  it('sends what somebody wants at once, and does not call it urgent', async () => {
    const s = await scene();
    await s.choose(instant);
    await s.notify('project.end_date_passed');
    const [email, ...rest] = await mine(s, NOW + MIN);
    expect(rest).toEqual([]);
    expect(email?.subject).toContain(s.project.code);
    expect(email?.subject).not.toMatch(/urgent|[\u2066-\u2069]/i);
    expect(await states(s)).toEqual(['sent']);
    expect(await mine(s, MONDAY)).toEqual([]);
  });

  it('puts several of one run into one email', async () => {
    const s = await scene();
    await s.choose(instant);
    await s.notify('project.end_date_passed');
    await s.notify('project.end_date_passed', NOW + 1);
    const sent = await mine(s, NOW + MIN);
    expect(sent.map((email) => email.subject)).toEqual(['2 new notifications']);
  });

  it('after ten a day the rest waits for the summary', async () => {
    const s = await scene();
    await s.choose(instant);
    for (let index = 0; index < 11; index += 1) {
      await s.notify('project.end_date_passed', NOW + index * MIN);
      expect(await mine(s, NOW + index * MIN + 1)).toHaveLength(index < 10 ? 1 : 0);
    }
    const [summary] = await mine(s, MONDAY);
    expect(summary?.subject).toContain('summary');
    expect(summary?.text).toContain('Reminders (1)');
  });

  it('a stale one joins the summary', async () => {
    const s = await scene();
    await s.choose(instant);
    await s.notify('project.end_date_passed', NOW - 30 * HOUR);
    const [email] = await mine(s, NOW);
    expect(email?.subject).toContain('Your summary');
  });
});

describe('US-072 no email', () => {
  it('for what was read, switched off or handled before the migration', async () => {
    const s = await scene();
    await s.notify('project.end_date_passed');
    await run(NOW + MIN);
    const [item] = await items(s);
    must(await s.client.call('POST', `/notifications/${item?.id ?? ''}/read`), 204);
    expect(await mine(s, MONDAY)).toEqual([]);
    expect(await states(s)).toEqual(['skipped']);

    // Marked as unread again: seen, so still no email.
    must(await s.client.call('POST', `/notifications/${item?.id ?? ''}/unread`), 204);
    expect((await items(s))[0]?.readAt).toBeNull();
    expect(await mine(s, MONDAY + 24 * HOUR)).toEqual([]);

    await s.choose([{ category: 'reminders', email: 'off' }]);
    await s.notify('project.end_date_passed', MONDAY + 25 * HOUR);
    expect(await mine(s, MONDAY + 48 * HOUR)).toEqual([]);

    const old = await scene();
    await old.notify('project.end_date_passed');
    await sql(
      `UPDATE notification SET email_state = 'skipped' WHERE recipient_user_id = ?`,
      old.account.id,
    );
    expect(await mine(old, MONDAY)).toEqual([]);
  });

  it('for somebody who lost access or whose account is suspended', async () => {
    const s = await scene();
    await s.notify('project.end_date_passed');
    await sql('DELETE FROM user_role WHERE user_id = ? AND project_id = ?', s.account.id, s.project.id);
    await sql(`UPDATE user_role SET role_code = 'worker' WHERE user_id = ?`, s.account.id);
    expect(await mine(s, MONDAY)).toEqual([]);
    expect(await states(s)).toEqual(['skipped']);

    const suspended = await scene();
    await suspended.notify('project.end_date_passed');
    await sql(`UPDATE user SET status = 'suspended' WHERE id = ?`, suspended.account.id);
    expect(await mine(suspended, MONDAY)).toEqual([]);
    expect(await states(suspended)).toEqual(['skipped']);
  });

  it('while the company is suspended; read-only companies still get theirs', async () => {
    const s = await scene();
    await s.notify('project.end_date_passed');
    await sql(`UPDATE company SET status = 'suspended' WHERE id = ?`, s.target.id);
    expect(await mine(s, MONDAY)).toEqual([]);
    expect(await states(s)).toEqual(['waiting']);

    const reading = await scene();
    await reading.notify('project.end_date_passed');
    await makeReadOnly(reading.target);
    expect(await mine(reading, MONDAY)).toHaveLength(1);
  });
});

describe('PLT-48 preferences', () => {
  it('own choice, then the company default, then the platform', async () => {
    const s = await scene();
    const read = async () =>
      must(
        await s.client.call<NotificationPreferenceDto[]>('GET', '/me/notification-preferences'),
      );
    const of = (rows: NotificationPreferenceDto[], category: string) =>
      rows.find((row) => row.category === category);
    expect(of(await read(), 'updates')).toMatchObject({ inApp: true, email: 'off', source: 'platform' });

    refused(
      await s.client.call('PUT', '/company/notification-defaults', {
        body: { items: [{ category: 'updates', email: 'daily' }] },
      }),
      403,
    );
    must(
      await s.admin.call('PUT', '/company/notification-defaults', {
        body: { items: [{ category: 'updates', email: 'daily' }] },
      }),
    );
    expect(of(await read(), 'updates')).toMatchObject({ email: 'daily', source: 'company' });
    await s.choose([{ category: 'updates', inApp: false, email: 'off' }]);
    expect(of(await read(), 'updates')).toMatchObject({ inApp: false, email: 'off', source: 'own' });
    await s.choose([{ category: 'updates', inApp: null, email: null }]);
    expect(of(await read(), 'updates')).toMatchObject({ inApp: true, email: 'daily', source: 'company' });

    const audit = await harness.env.DB.prepare(
      `SELECT count(*) AS n FROM audit_log WHERE company_id = ? AND action = 'company.notification_defaults.updated'`,
    )
      .bind(s.target.id)
      .first<{ n: number }>();
    expect(audit?.n).toBe(1);
  });

  it('refuses to hide urgent ones, and an email switch where there is none', async () => {
    const s = await scene();
    const put = (item: Record<string, unknown>) =>
      s.client.call('PUT', '/me/notification-preferences', { body: { items: [item] } });
    refused(await put({ category: 'urgent', inApp: false }), 422);
    refused(await put({ category: 'subscription', email: 'daily' }), 422);
    refused(await put({ category: 'nonsense', email: 'daily' }), 422);
  });

  it('works in a read-only company', async () => {
    const s = await scene();
    await makeReadOnly(s.target);
    await s.choose([{ category: 'comments', email: 'daily' }]);
  });
});

describe('US-071 notification center', () => {
  it('filters by category, project and period, and marks what matches', async () => {
    const s = await scene();
    await s.notify('project.end_date_passed');
    await s.notify('action.closed', NOW + 1);
    await s.notify('action.closed', NOW + 48 * HOUR);
    expect(await items(s, '?category=updates')).toHaveLength(2);
    expect(await items(s, '?category=updates,reminders')).toHaveLength(3);
    expect(await items(s, `?project=${s.project.id}`)).toHaveLength(3);
    expect(await items(s, '?from=2027-01-05&to=2027-01-05')).toHaveLength(1);
    refused(await s.client.call('GET', '/notifications?from=2025-01-01&to=2027-01-05'), 422);
    expect(
      must(await s.client.call<NotificationProjectDto[]>('GET', '/notifications/projects')),
    ).toEqual([{ id: s.project.id, code: s.project.code, name: 'Riyadh Metro' }]);

    expect(
      must(
        await s.client.call<{ marked: number }>('POST', '/notifications/read-all', {
          body: { category: ['updates'] },
        }),
      ),
    ).toEqual({ marked: 2 });
    expect((await items(s, '?unread=true')).map((row) => row.type)).toEqual([
      'project.end_date_passed',
    ]);
  });

  it('keeps a hidden category out of the bell, the count and the list, not out of the record', async () => {
    const s = await scene();
    await s.choose([{ category: 'reports', inApp: false, email: 'daily' }]);
    await s.notify('report.ready');
    const count = async () =>
      must(await s.client.call<{ count: number }>('GET', '/notifications/unread-count')).count;
    expect(await count()).toBe(0);
    expect(await items(s)).toEqual([]);
    expect(await items(s, '?hidden=true')).toHaveLength(1);
    // Hidden in the app, wanted by email.
    expect(await mine(s, MONDAY)).toHaveLength(1);
  });

  it('shows urgent unread ones first in the bell', async () => {
    const s = await scene();
    await s.notify('permit.suspended');
    await s.notify('project.archived', NOW + HOUR);
    const bell = must(
      await s.client.call<{ items: { type: string }[] }>('GET', '/notifications/bell'),
    );
    expect(bell.items.map((row) => row.type)).toEqual(['permit.suspended', 'project.archived']);
  });

  it("nobody marks another person's notification as unread", async () => {
    const s = await scene();
    await s.notify('project.archived');
    const [item] = await items(s);
    refused(await s.admin.call('POST', `/notifications/${item?.id ?? ''}/unread`), 404);
  });
});

describe('US-072 an urgent notification', () => {
  it('about a critical event leaves within a run, with the project in the subject', async () => {
    const s = await scene();
    const base = `/projects/${s.project.id}/safety-events`;
    const settings = must(
      await s.admin.call<SafetySettingsDto>('GET', '/safety-event-settings'),
    );
    const { account: worker, client } = await signedIn(s.target, 'worker');
    await giveProjectRole(worker.id, s.target, s.project.id, 'worker');
    must(
      await client.call('POST', base, {
        body: {
          typeId: settings.types.find((type) => type.nameEn === 'Unsafe Condition')?.id,
          title: 'Missing edge protection, level 3',
          description: 'The east side of the level 3 slab has no edge protection.',
          occurredAt: Date.now() - HOUR,
          reportedSeverity: 'critical',
        },
      }),
      201,
    );
    const [email] = await mine(s, Date.now() + MIN);
    expect(email?.subject).toBe(`Urgent: critical event reported on ${s.project.code}`);
    expect(email?.text).toContain('Open the event');
  });
});

