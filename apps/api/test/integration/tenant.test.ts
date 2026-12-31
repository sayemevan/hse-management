import { type TenantDto } from '@hse/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadConfig } from '../../src/config/config';
import { companyUrl } from '../../src/core/http/public-urls';
import { resolveHost } from '../../src/modules/company/tenant-host';
import { TestClient } from '../support/http';
import { seedCompany, seedUser } from '../support/seed';
import { type IntegrationEnv, startIntegrationEnv } from '../support/test-env';

let harness: IntegrationEnv;
beforeAll(async () => {
  harness = await startIntegrationEnv();
});
afterAll(async () => {
  await harness.dispose();
});

describe('resolveHost (PLT-02)', () => {
  it.each([
    ['localhost', { kind: 'platform' }],
    ['www.localhost', { kind: 'platform' }],
    ['localhost:3000', { kind: 'platform' }],
    ['acme.localhost', { kind: 'company', slug: 'acme' }],
    ['ACME.localhost:3000', { kind: 'company', slug: 'acme' }],
    ['abc.localhost', { kind: 'company', slug: 'abc' }],
    [`${'x'.repeat(30)}.localhost`, { kind: 'company', slug: 'x'.repeat(30) }],
  ])('%s', (host, expected) => {
    expect(resolveHost(host, 'localhost', '.')).toEqual(expected);
  });

  it.each([
    'ab.localhost',
    `${'x'.repeat(31)}.localhost`,
    'admin.localhost',
    'api.localhost',
    'a.b.localhost',
    'acme.example.com',
    '-acme.localhost',
    undefined,
  ])('rejects %s', (host) => {
    expect(resolveHost(host, 'localhost', '.')).toEqual({ kind: 'unknown' });
  });

  it.each([
    ['hse.example.com', { kind: 'platform' }],
    ['acme-hse.example.com', { kind: 'company', slug: 'acme' }],
    ['ACME-hse.example.com:443', { kind: 'company', slug: 'acme' }],
    ['al-noor-hse.example.com', { kind: 'company', slug: 'al-noor' }],
    // A slug that itself ends in "-hse" keeps it: only the last suffix is the base domain.
    ['acme-hse-hse.example.com', { kind: 'company', slug: 'acme-hse' }],
    // Other sites on the same parent domain, reserved slugs and the "." form are not companies.
    ['example.com', { kind: 'unknown' }],
    ['shop.example.com', { kind: 'unknown' }],
    ['acmehse.example.com', { kind: 'unknown' }],
    ['-hse.example.com', { kind: 'unknown' }],
    ['admin-hse.example.com', { kind: 'unknown' }],
    ['acme.hse.example.com', { kind: 'unknown' }],
    ['a.acme-hse.example.com', { kind: 'unknown' }],
  ])('with "-" as separator: %s', (host, expected) => {
    expect(resolveHost(host, 'hse.example.com', '-')).toEqual(expected);
  });
});

describe('GET /tenant', () => {
  it('returns the public company profile on its subdomain', async () => {
    const company = await seedCompany(harness.env, { defaultLanguage: 'ar' });
    const result = await new TestClient(harness.env, company.host).call<TenantDto>(
      'GET',
      '/tenant',
    );

    expect(result.status).toBe(200);
    expect(result.body.data).toEqual({
      context: 'company',
      company: {
        name: `Company ${company.slug}`,
        logoUrl: null,
        defaultLanguage: 'ar',
        timeZone: 'Asia/Riyadh',
        subscription: null,
      },
    });
  });

  it('returns the platform context on the base domain', async () => {
    const result = await new TestClient(harness.env, 'localhost:3000').call<TenantDto>(
      'GET',
      '/tenant',
    );
    expect(result.body.data).toEqual({ context: 'platform', companyHostSeparator: '.' });
  });

  it('hides a company that is not approved yet behind the same not-found answer', async () => {
    const company = await seedCompany(harness.env, { status: 'pending_verification' });
    const result = await new TestClient(harness.env, company.host).call('GET', '/tenant');
    expect(result.status).toBe(404);
    expect(result.body.error.code).toBe('TENANT_NOT_FOUND');
  });

  it('says that a company is suspended, and nothing else (US-117 FR-4)', async () => {
    const company = await seedCompany(harness.env, { status: 'suspended' });
    const result = await new TestClient(harness.env, company.host).call('GET', '/tenant');
    expect(result.status).toBe(403);
    expect(result.body.error.code).toBe('COMPANY_SUSPENDED');
    expect(JSON.stringify(result.body)).not.toContain(company.slug);
  });

  it('answers unknown and reserved subdomains with 404', async () => {
    for (const host of ['nobody-here.localhost', 'admin.localhost']) {
      const result = await new TestClient(harness.env, host).call('GET', '/tenant');
      expect(result.status).toBe(404);
      expect(result.body.error.code).toBe('TENANT_NOT_FOUND');
    }
  });

  it('ignores x-forwarded-host when it is not trusted', async () => {
    const company = await seedCompany(harness.env);
    const client = new TestClient({ ...harness.env, TRUST_FORWARDED_HOST: 'false' }, company.host);
    // Without trust, the API falls back to the Host header, which the test runtime doesn't set.
    const result = await client.call('GET', '/tenant');
    expect(result.status).toBe(404);
  });
});

describe('companies at <slug>-<base domain> (D-85)', () => {
  const vars = {
    BASE_DOMAIN: 'hse.example.com',
    COMPANY_HOST_SEPARATOR: '-',
    PLATFORM_URL: 'https://hse.example.com',
  };

  it('serves each company on its own address only', async () => {
    const env = { ...harness.env, ...vars };
    const companyA = await seedCompany(harness.env);
    const companyB = await seedCompany(harness.env);
    const userA = await seedUser(harness.env, { companyId: companyA.id });

    const platform = await new TestClient(env, 'hse.example.com').call<TenantDto>('GET', '/tenant');
    expect(platform.body.data).toEqual({ context: 'platform', companyHostSeparator: '-' });

    const clientA = new TestClient(env, `${companyA.slug}-hse.example.com`);
    const profile = await clientA.call<TenantDto>('GET', '/tenant');
    expect(profile.body.data.company?.name).toBe(`Company ${companyA.slug}`);
    expect((await clientA.login(userA.email, userA.password)).status).toBe(200);

    const clientB = new TestClient(env, `${companyB.slug}-hse.example.com`);
    const crossed = await clientB.call('GET', '/auth/me', { token: clientA.accessToken });
    expect(crossed.status).toBe(403);
    expect(crossed.body.error.code).toBe('TENANT_ACCESS_DENIED');
  });

  it('writes links in both forms', () => {
    const local = loadConfig(harness.env);
    expect(companyUrl(local, 'acme', '/login')).toBe('http://acme.localhost:3000/login');
    const hosted = loadConfig({ ...harness.env, ...vars });
    expect(companyUrl(hosted, 'acme', '/login')).toBe('https://acme-hse.example.com/login');
  });

  it('refuses any other separator', () => {
    expect(() => loadConfig({ ...harness.env, COMPANY_HOST_SEPARATOR: '_' })).toThrow();
  });
});

describe('cross-company access', () => {
  it('rejects a token from company A on company B and audits it', async () => {
    const companyA = await seedCompany(harness.env);
    const companyB = await seedCompany(harness.env);
    const userA = await seedUser(harness.env, { companyId: companyA.id });

    const clientA = new TestClient(harness.env, companyA.host);
    expect((await clientA.login(userA.email, userA.password)).status).toBe(200);

    const clientB = new TestClient(harness.env, companyB.host);
    const result = await clientB.call('GET', '/auth/me', { token: clientA.accessToken });
    expect(result.status).toBe(403);
    expect(result.body.error.code).toBe('TENANT_ACCESS_DENIED');

    const audited = await harness.env.DB.prepare(
      "SELECT count(*) AS n FROM audit_log WHERE action = 'tenant.access.denied' AND actor_user_id = ?",
    )
      .bind(userA.id)
      .first<{ n: number }>();
    expect(audited?.n).toBe(1);
  });

  it('does not let a company user sign in on another company or the base domain', async () => {
    const companyA = await seedCompany(harness.env);
    const companyB = await seedCompany(harness.env);
    const userA = await seedUser(harness.env, { companyId: companyA.id });

    for (const host of [companyB.host, 'localhost']) {
      const result = await new TestClient(harness.env, host).login(userA.email, userA.password);
      expect(result.status).toBe(401);
      expect(result.body.error.code).toBe('INVALID_CREDENTIALS');
    }
  });

  it('lets the System Owner sign in only on the base domain (O-3)', async () => {
    const owner = await seedUser(harness.env, { companyId: null });
    const company = await seedCompany(harness.env);

    expect(
      (await new TestClient(harness.env, 'localhost').login(owner.email, owner.password)).status,
    ).toBe(200);
    expect(
      (await new TestClient(harness.env, company.host).login(owner.email, owner.password)).status,
    ).toBe(401);
  });
});
