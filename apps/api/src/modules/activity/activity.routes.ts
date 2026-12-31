import { activityCenterQuerySchema } from '@hse/shared';
import { type Context, Hono } from 'hono';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError } from '../../core/errors/app-error';
import { ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import { permissionResolverFor, validateIdentitySession } from '../identity';
import { ActivityCenterService } from './activity-center.service';

const signedIn = authenticate(validateIdentitySession);

function tenantCompany(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

const service = (c: Context<AppEnv>) =>
  new ActivityCenterService({
    db: createDatabase(c.env.DB),
    resolver: permissionResolverFor(c),
    clock: Date.now,
  });

/** `/api/v1/activity` — US-119. No permission of its own: everyone gets what they may read. */
export const activityRoutes = new Hono<AppEnv>()
  .get('/', signedIn, validate('query', activityCenterQuerySchema), async (c) =>
    ok(c, await service(c).list(tenantCompany(c), c.get('principal'), c.req.valid('query'))),
  )
  .get('/options', signedIn, async (c) =>
    ok(c, await service(c).options(tenantCompany(c), c.get('principal'))),
  );
