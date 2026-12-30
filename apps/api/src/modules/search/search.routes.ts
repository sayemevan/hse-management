import {
  createSavedFilterRequestSchema,
  savedFilterQuerySchema,
  searchQuerySchema,
  updateSavedFilterRequestSchema,
} from '@hse/shared';
import { type Context, Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError } from '../../core/errors/app-error';
import { created, ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import { permissionResolverFor, validateIdentitySession } from '../identity';
import { SavedFilterService } from './saved-filter.service';
import { SearchService } from './search.service';

const signedIn = authenticate(validateIdentitySession);
/** The company of the subdomain; search doesn't exist on the base domain. */
function tenantCompany(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

const idParam = z.object({ filterId: z.uuid() });

function deps(c: Context<AppEnv>) {
  return {
    db: createDatabase(c.env.DB),
    resolver: permissionResolverFor(c),
    clock: Date.now,
    requestId: c.get('requestId'),
  };
}

/** `/api/v1/search` — US-079, US-080. No permission of its own (O-326). */
export const searchRoutes = new Hono<AppEnv>()
  .get('/', signedIn, validate('query', searchQuerySchema), async (c) =>
    ok(
      c,
      await new SearchService(deps(c)).search(
        tenantCompany(c),
        c.get('principal'),
        c.req.valid('query'),
      ),
    ),
  )
  .get('/options', signedIn, async (c) =>
    ok(c, await new SearchService(deps(c)).options(tenantCompany(c), c.get('principal'))),
  );

/** `/api/v1/me/saved-filters` — US-081: the signed-in user's own rows only. */
export const savedFilterRoutes = new Hono<AppEnv>()
  .get('/saved-filters', signedIn, validate('query', savedFilterQuerySchema), async (c) => {
    const { list, project } = c.req.valid('query');
    return ok(
      c,
      await new SavedFilterService(deps(c)).list(
        tenantCompany(c),
        c.get('principal'),
        list,
        project,
      ),
    );
  })
  .post('/saved-filters', signedIn, validate('json', createSavedFilterRequestSchema), async (c) =>
    created(
      c,
      await new SavedFilterService(deps(c)).create(
        tenantCompany(c),
        c.get('principal'),
        c.req.valid('json'),
      ),
    ),
  )
  .patch(
    '/saved-filters/:filterId',
    signedIn,
    validate('param', idParam),
    validate('json', updateSavedFilterRequestSchema),
    async (c) =>
      ok(
        c,
        await new SavedFilterService(deps(c)).update(
          tenantCompany(c),
          c.get('principal'),
          c.req.valid('param').filterId,
          c.req.valid('json'),
        ),
      ),
  )
  .delete('/saved-filters/:filterId', signedIn, validate('param', idParam), async (c) => {
    await new SavedFilterService(deps(c)).remove(
      tenantCompany(c),
      c.get('principal'),
      c.req.valid('param').filterId,
    );
    return ok(c, { deleted: true });
  });
