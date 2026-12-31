import {
  createReportRunRequestSchema,
  reportPreviewQuerySchema,
  reportRunListQuerySchema,
} from '@hse/shared';
import { type Context, Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError } from '../../core/errors/app-error';
import { requestMeta } from '../../core/http/request-meta';
import { accepted, contentDisposition, ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import { FILE_CATEGORIES } from '../../platform/file-storage';
import { idempotencyClaimOf, idempotent } from '../../platform/sync';
import { validateIdentitySession } from '../identity';
import { ReportService } from './report.service';

const signedIn = authenticate(validateIdentitySession);
const runParam = z.object({ runId: z.uuid() });
const keyParam = z.object({ key: z.string().max(60) });

function tenantCompany(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

const service = (c: Context<AppEnv>) =>
  new ReportService({
    db: createDatabase(c.env.DB),
    bucket: c.env.FILES,
    queue: c.env.JOBS,
    clock: Date.now,
    meta: requestMeta(c),
    logger: c.get('logger'),
  });

/** `/api/v1/reports` — PLT-45: the reports this person may make, and their previews. */
export const reportRoutes = new Hono<AppEnv>()
  .get('/', signedIn, async (c) =>
    ok(c, await service(c).list(tenantCompany(c), c.get('principal'))),
  )
  .get(
    '/:key/preview',
    signedIn,
    validate('param', keyParam),
    validate('query', reportPreviewQuerySchema),
    async (c) => {
      const { language, from, to, projects, ...rest } = c.req.valid('query');
      const filters = Object.fromEntries(
        Object.entries(rest).map(([name, value]) => [name, String(value)]),
      );
      return ok(
        c,
        await service(c).preview(
          tenantCompany(c),
          c.get('principal'),
          c.req.valid('param').key,
          language,
          { from, to, projectIds: projects ? projects.split(',') : undefined, filters },
        ),
      );
    },
  );

const replayRun = idempotent({
  companyIdOf: (c) => tenantCompany(c).id,
  read: (c, id) => service(c).run(tenantCompany(c), c.get('principal'), id),
});

/** `/api/v1/report-runs` — requested files (US-069, US-070). Access is checked in the service. */
export const reportRunRoutes = new Hono<AppEnv>()
  .post('/', signedIn, replayRun, validate('json', createReportRunRequestSchema), async (c) =>
    accepted(
      c,
      await service(c).create(
        tenantCompany(c),
        c.get('principal'),
        c.req.valid('json'),
        idempotencyClaimOf(c),
      ),
      { message: 'Report requested' },
    ),
  )
  .get('/', signedIn, validate('query', reportRunListQuerySchema), async (c) =>
    ok(c, await service(c).runs(tenantCompany(c), c.get('principal'), c.req.valid('query'))),
  )
  .get('/:runId', signedIn, validate('param', runParam), async (c) =>
    ok(
      c,
      await service(c).run(tenantCompany(c), c.get('principal'), c.req.valid('param').runId),
    ),
  )
  .get('/:runId/content', signedIn, validate('param', runParam), async (c) => {
    const { file, name } = await service(c).open(
      tenantCompany(c),
      c.get('principal'),
      c.req.valid('param').runId,
    );
    return c.body(file.body, 200, {
      'Content-Type': file.row.contentType,
      'Content-Length': String(file.row.sizeBytes),
      'Content-Disposition': contentDisposition('attachment', name),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': FILE_CATEGORIES.report_file.cacheControl,
      ETag: file.etag,
    });
  });
