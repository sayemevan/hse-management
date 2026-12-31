import { auditLogQuerySchema, platformAuditLogQuerySchema } from '@hse/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError } from '../../core/errors/app-error';
import { requestMeta } from '../../core/http/request-meta';
import { ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import {
  currentAccount,
  permissionResolverFor,
  requireCompanyPermission,
  requirePlatformPermission,
  validateIdentitySession,
} from '../identity';
import { AuditPageService } from './audit-page.service';

const signedIn = authenticate(validateIdentitySession);
const idParam = z.object({ id: z.uuid() });

function serviceFor(c: Context<AppEnv>): AuditPageService {
  return new AuditPageService({
    db: createDatabase(c.env.DB),
    meta: requestMeta(c),
    resolver: permissionResolverFor(c),
    principal: c.get('principal'),
    clock: Date.now,
  });
}

function tenantCompany(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

/** `/api/v1/audit-log` — PLT-47. Reading only: the module has no other route. */
export const auditLogRoutes = new Hono<AppEnv>()
  .get(
    '/',
    signedIn,
    requireCompanyPermission('audit.view'),
    validate('query', auditLogQuerySchema),
    async (c) => ok(c, await serviceFor(c).companyPage(tenantCompany(c), c.req.valid('query'))),
  )
  .get(
    '/:id',
    signedIn,
    requireCompanyPermission('audit.view'),
    validate('param', idParam),
    async (c) => ok(c, await serviceFor(c).companyEntry(tenantCompany(c), c.req.valid('param').id)),
  );

/** `/api/v1/platform/audit-log` — PLT-47, O-369. */
export const platformAuditLogRoutes = new Hono<AppEnv>()
  .get(
    '/',
    signedIn,
    requirePlatformPermission('platform.audit.view'),
    validate('query', platformAuditLogQuerySchema),
    async (c) =>
      ok(
        c,
        await serviceFor(c).platformPage(
          c.req.valid('query'),
          currentAccount(c).timeZone ?? 'Asia/Riyadh',
        ),
      ),
  )
  .get(
    '/:id',
    signedIn,
    requirePlatformPermission('platform.audit.view'),
    validate('param', idParam),
    async (c) => ok(c, await serviceFor(c).platformEntry(c.req.valid('param').id)),
  );
