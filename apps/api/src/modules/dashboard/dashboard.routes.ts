import { companyDashboardQuerySchema } from '@hse/shared';
import { type Context, Hono } from 'hono';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError } from '../../core/errors/app-error';
import { ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import { permissionResolverFor, requireCompanyPermission, validateIdentitySession } from '../identity';
import { currentProject, requireProjectPermission } from '../project';
import { DashboardService } from './dashboard.service';

const signedIn = authenticate(validateIdentitySession);

function tenantCompany(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

const service = (c: Context<AppEnv>) =>
  new DashboardService({
    db: createDatabase(c.env.DB),
    resolver: permissionResolverFor(c),
    clock: Date.now,
    requestId: c.get('requestId'),
  });

/** `/api/v1/dashboard` — US-064. */
export const dashboardRoutes = new Hono<AppEnv>()
  .get('/me', signedIn, async (c) =>
    ok(c, await service(c).mine(tenantCompany(c), c.get('principal'))),
  )
  .get(
    '/company',
    signedIn,
    requireCompanyPermission('dashboard.company.view'),
    validate('query', companyDashboardQuerySchema),
    async (c) =>
      ok(c, await service(c).company(tenantCompany(c), c.get('principal'), c.req.valid('query'))),
  );

/** `/api/v1/projects/{id}/dashboard` — US-065. */
export const projectDashboardRoutes = new Hono<AppEnv>().get(
  '/:id/dashboard',
  signedIn,
  requireProjectPermission('projects.view'),
  async (c) =>
    ok(c, await service(c).project(tenantCompany(c), c.get('principal'), currentProject(c))),
);
