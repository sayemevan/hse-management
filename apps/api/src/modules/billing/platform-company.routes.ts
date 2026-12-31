import {
  extendTrialRequestSchema,
  liftSuspensionRequestSchema,
  planPricesRequestSchema,
  platformCompanyListQuerySchema,
  suspendCompanyRequestSchema,
} from '@hse/shared';
import { Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import { requestLanguage } from '../../core/http/request-language';
import { ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { requirePlatformPermission, validateIdentitySession } from '../identity';
import { billingContextFor } from './billing.routes';
import { CompanyAdministrationService } from './company-administration.service';
import { PlanPriceService } from './plan-price.service';

const signedIn = authenticate(validateIdentitySession);
const idParam = z.object({ id: z.uuid() });
const codeParam = z.object({ code: z.string().min(1).max(50) });

/** `/api/v1/platform/companies` — US-116, US-117. Base domain only. */
export const platformCompanyRoutes = new Hono<AppEnv>()
  .get(
    '/',
    signedIn,
    requirePlatformPermission('platform.companies.view'),
    validate('query', platformCompanyListQuerySchema),
    async (c) => {
      const { items, meta } = await new CompanyAdministrationService(billingContextFor(c)).list(
        c.req.valid('query'),
        requestLanguage(c),
      );
      return ok(c, items, { meta: { ...meta } });
    },
  )
  .get(
    '/:id',
    signedIn,
    requirePlatformPermission('platform.companies.view'),
    validate('param', idParam),
    async (c) =>
      ok(
        c,
        await new CompanyAdministrationService(billingContextFor(c)).detail(
          c.req.valid('param').id,
          requestLanguage(c),
        ),
      ),
  )
  .post(
    '/:id/suspend',
    signedIn,
    requirePlatformPermission('platform.companies.suspend'),
    validate('param', idParam),
    validate('json', suspendCompanyRequestSchema),
    async (c) => {
      const service = new CompanyAdministrationService(billingContextFor(c));
      const { id } = c.req.valid('param');
      await service.suspend(id, c.req.valid('json'), c.get('principal'));
      return ok(c, await service.detail(id, requestLanguage(c)), { message: 'Company suspended' });
    },
  )
  .post(
    '/:id/lift-suspension',
    signedIn,
    requirePlatformPermission('platform.companies.suspend'),
    validate('param', idParam),
    validate('json', liftSuspensionRequestSchema),
    async (c) => {
      const service = new CompanyAdministrationService(billingContextFor(c));
      const { id } = c.req.valid('param');
      await service.lift(id, c.req.valid('json'), c.get('principal'));
      return ok(c, await service.detail(id, requestLanguage(c)), { message: 'Suspension lifted' });
    },
  )
  .post(
    '/:id/trial-extension',
    signedIn,
    requirePlatformPermission('platform.trials.extend'),
    validate('param', idParam),
    validate('json', extendTrialRequestSchema),
    async (c) => {
      const service = new CompanyAdministrationService(billingContextFor(c));
      const { id } = c.req.valid('param');
      await service.extendTrial(id, c.req.valid('json'), c.get('principal'));
      return ok(c, await service.detail(id, requestLanguage(c)), { message: 'Trial extended' });
    },
  );

/** `/api/v1/platform/plans` — US-085. */
export const platformPlanRoutes = new Hono<AppEnv>()
  .get('/', signedIn, requirePlatformPermission('platform.plans.edit'), async (c) =>
    ok(c, await new PlanPriceService(billingContextFor(c)).list(requestLanguage(c))),
  )
  .put(
    '/:code/prices',
    signedIn,
    requirePlatformPermission('platform.plans.edit'),
    validate('param', codeParam),
    validate('json', planPricesRequestSchema),
    async (c) =>
      ok(
        c,
        await new PlanPriceService(billingContextFor(c)).setPrices(
          c.req.valid('param').code,
          c.req.valid('json'),
          c.get('principal'),
          requestLanguage(c),
        ),
        { message: 'Prices saved' },
      ),
  );
