import type {
  PlatformCompanyDetailDto,
  PlatformCompanyListItemDto,
  PlatformPlanDto,
  PlanDto,
  TenantDto,
} from '@hse/shared';
import { generateId, zonedDayStart, zonedIsoDate } from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadConfig } from '../../src/config/config';
import { Logger } from '../../src/core/logging/logger';
import { createDatabase } from '../../src/database/client';
import { subscriptionLifecycleJob } from '../../src/modules/billing';
import { dailyJobs } from '../../src/jobs';
import { TestClient } from '../support/http';
import { projectHelpers } from '../support/projects';
import { seedCompany, type SeededCompany, seedSubscription, seedUser } from '../support/seed';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

const DAY_MS = 86_400_000;
let harness: IntegrationEnv;
const helpers = projectHelpers(() => harness);
let owner: TestClient;

beforeAll(async () => {
  harness = await startIntegrationEnv();
  const account = await seedUser(harness.env, { companyId: null });
  owner = new TestClient(harness.env, 'localhost');
  await owner.login(account.email, account.password);
});
afterAll(async () => {
  await harness.dispose();
});

const path = (company: SeededCompany, rest = '') => `/platform/companies/${company.id}${rest}`;
const read = async (company: SeededCompany) =>
  (await owner.call<PlatformCompanyDetailDto>('GET', path(company))).body.data;
const suspend = (company: SeededCompany, extra: Record<string, unknown> = {}) =>
  owner.call<PlatformCompanyDetailDto>('POST', path(company, '/suspend'), {
    body: {
      reason: 'Stolen administrator account',
      sendReason: false,
      confirmSlug: company.slug,
      ...extra,
    },
  });
const lift = (company: SeededCompany) =>
  owner.call<PlatformCompanyDetailDto>('POST', path(company, '/lift-suspension'), { body: {} });
const extend = (company: SeededCompany, days: number, expectedTrialEnd: number) =>
  owner.call<PlatformCompanyDetailDto>('POST', path(company, '/trial-extension'), {
    body: { days, reason: 'Waiting for their management', expectedTrialEnd },
  });

function jobContext(clock: () => number = Date.now) {
  return {
    db: createDatabase(harness.env.DB),
    env: harness.env,
    config: loadConfig(harness.env),
    logger: new Logger('error'),
    clock,
    runId: `test-${generateId()}`,
  };
}

async function trialCompany(trialEndsAt: number): Promise<SeededCompany> {
  const company = await seedCompany(harness.env);
  await seedSubscription(harness.env, company.id, { planCode: 'enterprise', trialEndsAt });
  return company;
}

describe('US-117 suspend a company', () => {
  it('ends access at once, with a full cache, and leaves other companies alone', async () => {
    const company = await helpers.company();
    const other = await helpers.company();
    const admin = await helpers.signedIn(company, 'company_administrator');
    const neighbour = await helpers.signedIn(other, 'worker');
    // Fill the cache with "active".
    expect((await admin.client.call('GET', '/tenant')).status).toBe(200);
    const cached = await harness.env.CACHE.get(`tenant:slug:${company.slug}`);
    expect(cached).not.toBeNull();

    const done = await suspend(company, { sendReason: true });
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({ status: 'suspended', trial: { blocked: 'suspended' } });
    // The worst case: the old entry is still there.
    await harness.env.CACHE.put(`tenant:slug:${company.slug}`, cached ?? '');

    const call = await admin.client.call('GET', '/auth/me');
    expect(call.body.error.code).toBe('COMPANY_SUSPENDED');
    expect((await admin.client.call('GET', '/users')).body.error.code).toBe('COMPANY_SUSPENDED');
    expect((await admin.client.call('POST', '/auth/refresh')).status).toBe(403);
    const login = await admin.client.login(admin.account.email, admin.account.password);
    expect(login.body.error.code).toBe('COMPANY_SUSPENDED');
    expect((await neighbour.client.call('GET', '/auth/me')).status).toBe(200);

    await harness.env.CACHE.delete(`tenant:slug:${company.slug}`);
    expect((await admin.client.call('GET', '/tenant')).body.error.code).toBe('COMPANY_SUSPENDED');

    const mail = (await harness.mailbox.deliver()).find((m) => m.to === admin.account.email);
    expect(mail?.text).toContain('Stolen administrator account');
    const entry = await harness.env.DB.prepare(
      "SELECT new_value FROM audit_log WHERE action = 'company.suspended' AND company_id = ?",
    )
      .bind(company.id)
      .first<{ new_value: string }>();
    expect(JSON.parse(entry?.new_value ?? '{}')).toMatchObject({ sessionsEnded: 1 });
  });

  it('needs the exact address, and refuses a second suspension', async () => {
    const company = await helpers.company();
    expect((await suspend(company, { confirmSlug: 'something' })).status).toBe(422);
    const both = await Promise.all([suspend(company), suspend(company)]);
    expect(both.map((result) => result.status).sort()).toEqual([200, 409]);
    expect((await read(company)).suspensions).toHaveLength(1);
  });

  it('lifts: read-only when the trial ended meanwhile; everybody signs in again', async () => {
    const company = await trialCompany(Date.now() + DAY_MS);
    const admin = await helpers.signedIn(company, 'company_administrator');
    await suspend(company);
    await helpers.makeReadOnly(company);
    // The daily job doesn't lift it.
    await subscriptionLifecycleJob.run(jobContext());
    expect((await read(company)).status).toBe('suspended');

    const lifted = await lift(company);
    expect(lifted.body.data).toMatchObject({ status: 'read_only', state: 'read_only' });
    expect(lifted.body.data.suspensions[0]?.liftedAt).not.toBeNull();
    expect((await admin.client.call('GET', '/auth/me')).status).toBe(401);
    expect((await admin.client.login(admin.account.email, admin.account.password)).status).toBe(200);
    expect((await lift(company)).body.error).toMatchObject({
      code: 'COMPANY_STATUS_CONFLICT',
      params: { status: 'read_only' },
    });
  });

  it('no job writes a notification or an email; one from before is not sent', async () => {
    const company = await trialCompany(Date.now() + 2 * DAY_MS);
    const admin = await helpers.signedIn(company, 'company_administrator');
    const project = await helpers.createProject(admin.client);
    await helpers.giveProjectRole(admin.account.id, company, project.id, 'safety_officer', {
      until: Date.now() + 3 * DAY_MS,
    });
    await admin.client.call('POST', `/projects/${project.id}/actions`, {
      body: {
        title: 'Repair the guard rail',
        dueOn: zonedIsoDate(Date.now() + DAY_MS, 'Asia/Riyadh'),
        priority: 'high',
        category: 'safety',
        type: 'corrective',
        ownerId: admin.account.id,
      },
    });
    // An email that waits in the queue.
    await admin.client.call('POST', '/auth/forgot-password', {
      body: { email: admin.account.email },
    });
    await suspend(company);
    const before = await harness.env.DB.prepare(
      'SELECT count(*) AS n FROM notification WHERE company_id = ?',
    )
      .bind(company.id)
      .first<{ n: number }>();
    await dailyJobs.runAll(jobContext());
    const after = await harness.env.DB.prepare(
      'SELECT count(*) AS n FROM notification WHERE company_id = ?',
    )
      .bind(company.id)
      .first<{ n: number }>();
    expect(after?.n).toBe(before?.n);
    const mails = (await harness.mailbox.deliver()).filter((m) => m.to === admin.account.email);
    // Only the one that says so.
    expect(mails).toHaveLength(1);
    expect(mails[0]?.subject).toContain('suspended');
  });

  it('is refused for a company administrator and unknown companies', async () => {
    const company = await helpers.company();
    const admin = await helpers.signedIn(company, 'company_administrator');
    expect((await admin.client.call('GET', '/platform/companies')).status).toBe(404);
    const wrongHost = new TestClient(harness.env, 'localhost');
    wrongHost.accessToken = admin.client.accessToken;
    expect((await wrongHost.call('GET', '/platform/companies')).status).toBe(403);
    expect((await owner.call('GET', `/platform/companies/${generateId()}`)).status).toBe(404);
  });

  it('lists with search and filters', async () => {
    const company = await helpers.company();
    await suspend(company);
    const list = async (query: string) =>
      (await owner.call<PlatformCompanyListItemDto[]>('GET', `/platform/companies?${query}`)).body
        .data;
    expect((await list(`search=${company.slug}`)).map((row) => row.id)).toEqual([company.id]);
    expect((await list('status=suspended&pageSize=100')).map((row) => row.id)).toContain(
      company.id,
    );
    expect(await list(`search=${company.slug}&state=grace`)).toEqual([]);
  });
});

describe('US-116 extend a trial', () => {
  it('adds days to the end of the day, and a read-only company can write at once', async () => {
    const end = Date.now() - 3 * DAY_MS;
    const company = await trialCompany(end);
    const admin = await helpers.signedIn(company, 'company_administrator');
    await subscriptionLifecycleJob.run(jobContext());
    expect((await read(company)).status).toBe('read_only');

    const result = await extend(company, 14, end);
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.data).toMatchObject({
      status: 'active',
      state: 'trial',
      trial: { daysLeft: 46, blocked: null },
    });
    const newEnd = result.body.data.trialEndsAt ?? 0;
    const lastDay = zonedIsoDate(Date.now() + 14 * DAY_MS, 'Asia/Riyadh');
    expect(zonedIsoDate(newEnd, 'Asia/Riyadh')).toBe(lastDay);
    expect(newEnd + 1 - zonedDayStart(lastDay, 'Asia/Riyadh')).toBe(DAY_MS);

    await helpers.createProject(admin.client);
    const tenant = await admin.client.call<TenantDto>('GET', '/tenant');
    expect(JSON.stringify(tenant.body.data)).toContain('"state":"trial"');

    await subscriptionLifecycleJob.run(jobContext());
    expect((await read(company)).status).toBe('active');

    // The 7-day reminder comes again before the new end.
    await harness.mailbox.deliver();
    await subscriptionLifecycleJob.run(jobContext(() => newEnd - 7 * DAY_MS));
    const mails = (await harness.mailbox.deliver()).filter((m) => m.to === admin.account.email);
    expect(mails.some((m) => m.subject.includes('trial ends'))).toBe(true);
  });

  it('counts from the present end while the trial runs, and refuses an old page', async () => {
    const end = Date.now() + 5 * DAY_MS;
    const company = await trialCompany(end);
    const both = await Promise.all([extend(company, 10, end), extend(company, 10, end)]);
    expect(both.map((result) => result.status).sort()).toEqual([200, 409]);
    const now = await read(company);
    expect(zonedIsoDate(now.trialEndsAt ?? 0, 'Asia/Riyadh')).toBe(
      zonedIsoDate(end + 10 * DAY_MS, 'Asia/Riyadh'),
    );
    expect(now.extensions).toHaveLength(1);
  });

  it('refuses 0, 31, more than 60 in total, paid and suspended companies', async () => {
    const end = Date.now() + 5 * DAY_MS;
    const company = await trialCompany(end);
    expect((await extend(company, 0, end)).status).toBe(422);
    expect((await extend(company, 31, end)).status).toBe(422);
    let present = end;
    for (const days of [30, 25]) {
      present = (await extend(company, days, present)).body.data.trialEndsAt ?? 0;
    }
    expect((await extend(company, 6, present)).body.error).toMatchObject({
      code: 'TRIAL_EXTENSION_LIMIT',
      params: { daysLeft: 5 },
    });
    await suspend(company);
    expect((await extend(company, 1, present)).body.error).toMatchObject({
      code: 'TRIAL_NOT_EXTENDABLE',
      params: { reason: 'suspended' },
    });

    const paid = await seedCompany(harness.env);
    await seedSubscription(harness.env, paid.id, {
      status: 'read_only',
      trialEndsAt: end - 90 * DAY_MS,
      currentPeriodStart: end - 80 * DAY_MS,
      currentPeriodEnd: end - 50 * DAY_MS,
    });
    expect((await extend(paid, 5, end - 90 * DAY_MS)).body.error).toMatchObject({
      code: 'TRIAL_NOT_EXTENDABLE',
      params: { reason: 'paid' },
    });
  });

  it('keeps extensions and suspensions unchangeable in the database', async () => {
    const run = (sql: string) => harness.env.DB.prepare(sql).run();
    await expect(run('UPDATE subscription_extension SET days = 1')).rejects.toThrow(/append-only/);
    await expect(run('DELETE FROM subscription_extension')).rejects.toThrow(/append-only/);
    await expect(run("UPDATE company_suspension SET reason = 'x'")).rejects.toThrow(/lifted/);
    await expect(run('DELETE FROM company_suspension')).rejects.toThrow(/never deleted/);
  });
});

describe('US-085 plan prices', () => {
  it('sets, changes and empties prices; the public list follows; two editors conflict', async () => {
    const plans = async () =>
      (await owner.call<PlatformPlanDto[]>('GET', '/platform/plans')).body.data;
    const pro = (await plans()).at(-1);
    if (!pro) throw new Error('no plan');
    const save = (body: Record<string, unknown>) =>
      owner.call<PlatformPlanDto>('PUT', `/platform/plans/${pro.code}/prices`, { body });

    const saved = await save({
      monthlyPrice: '900',
      annualPrice: '9000.50',
      updatedAt: pro.updatedAt,
    });
    expect(saved.body.data).toMatchObject({ monthlyPrice: 900, annualPrice: 9000.5 });
    const shown = await owner.call<PlanDto[]>('GET', '/plans');
    expect(shown.body.data.find((plan) => plan.code === pro.code)).toMatchObject({
      monthlyPrice: 900,
    });
    const late = await save({ monthlyPrice: '1', annualPrice: null, updatedAt: pro.updatedAt });
    expect(late.body.error.code).toBe('PLAN_CHANGED');
    const { updatedAt } = saved.body.data;
    for (const monthlyPrice of ['0', '-5', '1.234', '1000001', '']) {
      expect((await save({ monthlyPrice, annualPrice: null, updatedAt })).status).toBe(422);
    }
    const empty = await save({ monthlyPrice: null, annualPrice: null, updatedAt });
    expect(empty.body.data).toMatchObject({ monthlyPrice: null, annualPrice: null });
  });
});
