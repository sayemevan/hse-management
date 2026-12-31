import { calendarDaysQuerySchema, calendarEntriesQuerySchema } from '@hse/shared';
import { type Context, Hono } from 'hono';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError } from '../../core/errors/app-error';
import { ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import { permissionResolverFor, validateIdentitySession } from '../identity';
import { CalendarService } from './calendar.service';

const signedIn = authenticate(validateIdentitySession);

function tenantCompany(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

const service = (c: Context<AppEnv>) =>
  new CalendarService({
    db: createDatabase(c.env.DB),
    resolver: permissionResolverFor(c),
    clock: Date.now,
    requestId: c.get('requestId'),
  });

/** `/api/v1/calendar` — US-118. No permission of its own: each module shows what its list shows. */
export const calendarRoutes = new Hono<AppEnv>()
  .get('/days', signedIn, validate('query', calendarDaysQuerySchema), async (c) =>
    ok(c, await service(c).days(tenantCompany(c), c.get('principal'), c.req.valid('query'))),
  )
  .get('/entries', signedIn, validate('query', calendarEntriesQuerySchema), async (c) =>
    ok(c, await service(c).entries(tenantCompany(c), c.get('principal'), c.req.valid('query'))),
  );
