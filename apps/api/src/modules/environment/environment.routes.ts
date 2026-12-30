import {
  recordActionRequestSchema,
  updateWasteRecordRequestSchema,
  voidWasteRecordRequestSchema,
  WASTE_FILE_KINDS,
  wasteListQuerySchema,
  wasteRecordRequestSchema,
  wasteTypeRequestSchema,
} from '@hse/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError, ValidationError } from '../../core/errors/app-error';
import { requestMeta } from '../../core/http/request-meta';
import { created, ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import { FILE_CATEGORIES } from '../../platform/file-storage';
import {
  permissionResolverFor,
  requireCompanyPermission,
  validateIdentitySession,
} from '../identity';
import { currentProject, requireProjectPermission } from '../project';
import { EnvironmentContext } from './environment-context';
import { environmentOverview } from './overview.service';
import { WasteService } from './waste.service';

const signedIn = authenticate(validateIdentitySession);
const onProject = requireProjectPermission('projects.view');
const waste = requireProjectPermission('projects.waste.view');
const settings = requireCompanyPermission('environment.settings.manage');
const idParam = z.object({ id: z.uuid() });
const recordParam = z.object({ recordId: z.uuid() });
const fileParam = z.object({ recordId: z.uuid(), fileId: z.uuid() });

function tenantOf(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

function service(c: Context<AppEnv>): WasteService {
  return new WasteService(
    new EnvironmentContext({
      db: createDatabase(c.env.DB),
      meta: requestMeta(c),
      clock: Date.now,
      bucket: c.env.FILES,
      resolver: permissionResolverFor(c),
    }),
  );
}

const at = (c: Context<AppEnv>) => [tenantOf(c), currentProject(c), c.get('principal')] as const;

/** `/api/v1/environment-settings` — waste types (US-103, O-292). */
export const environmentSettingsRoutes = new Hono<AppEnv>()
  .get('/waste-types', signedIn, settings, async (c) =>
    ok(c, { types: await service(c).types.list(tenantOf(c).id) }),
  )
  .post('/waste-types', signedIn, settings, validate('json', wasteTypeRequestSchema), async (c) =>
    created(
      c,
      await service(c).types.create(tenantOf(c), c.get('principal'), c.req.valid('json')),
    ),
  )
  .patch(
    '/waste-types/:id',
    signedIn,
    settings,
    validate('param', idParam),
    validate('json', wasteTypeRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).types.update(
          tenantOf(c),
          c.get('principal'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
      ),
  )
  .post('/waste-types/:id/retire', signedIn, settings, validate('param', idParam), async (c) =>
    ok(
      c,
      await service(c).types.setStatus(
        tenantOf(c),
        c.get('principal'),
        c.req.valid('param').id,
        'retired',
      ),
    ),
  )
  .post('/waste-types/:id/reactivate', signedIn, settings, validate('param', idParam), async (c) =>
    ok(
      c,
      await service(c).types.setStatus(
        tenantOf(c),
        c.get('principal'),
        c.req.valid('param').id,
        'active',
      ),
    ),
  );

const RECORD = '/:id/waste-records/:recordId';

/** `/api/v1/projects/{id}/environment/overview` and `…/waste-records` — US-103, US-105. */
export const projectEnvironmentRoutes = new Hono<AppEnv>()
  .get('/:id/environment/overview', signedIn, onProject, async (c) =>
    ok(c, await environmentOverview(service(c).ctx, ...at(c))),
  )
  .get(
    '/:id/waste-records',
    signedIn,
    waste,
    validate('query', wasteListQuerySchema),
    async (c) => ok(c, await service(c).list(...at(c), c.req.valid('query'))),
  )
  .get('/:id/waste-records/options', signedIn, waste, async (c) =>
    ok(c, await service(c).options(...at(c))),
  )
  .post(
    '/:id/waste-records',
    signedIn,
    waste,
    validate('json', wasteRecordRequestSchema),
    async (c) => created(c, await service(c).create(...at(c), c.req.valid('json'))),
  )
  .get(RECORD, signedIn, waste, validate('param', recordParam), async (c) =>
    ok(c, await service(c).detail(...at(c), c.req.valid('param').recordId)),
  )
  .patch(
    RECORD,
    signedIn,
    waste,
    validate('param', recordParam),
    validate('json', updateWasteRecordRequestSchema),
    async (c) =>
      ok(c, await service(c).update(...at(c), c.req.valid('param').recordId, c.req.valid('json'))),
  )
  .post(
    `${RECORD}/void`,
    signedIn,
    waste,
    validate('param', recordParam),
    validate('json', voidWasteRecordRequestSchema),
    async (c) =>
      ok(c, await service(c).void(...at(c), c.req.valid('param').recordId, c.req.valid('json'))),
  )
  .post(
    `${RECORD}/actions`,
    signedIn,
    waste,
    validate('param', recordParam),
    validate('json', recordActionRequestSchema),
    async (c) =>
      created(
        c,
        await service(c).raiseAction(...at(c), c.req.valid('param').recordId, c.req.valid('json')),
      ),
  )
  .post(`${RECORD}/files`, signedIn, waste, validate('param', recordParam), async (c) => {
    const form = await c.req.formData().catch(() => null);
    const upload = form?.get('file');
    if (!(upload instanceof File))
      throw new ValidationError([{ path: 'file', message: 'required' }]);
    const kind = z.enum(WASTE_FILE_KINDS).safeParse(form?.get('kind') ?? 'other');
    if (!kind.success) throw new ValidationError([{ path: 'kind', message: 'invalid' }]);
    return created(
      c,
      await service(c).addFile(...at(c), c.req.valid('param').recordId, upload, kind.data),
    );
  })
  .get(`${RECORD}/files/:fileId`, signedIn, waste, validate('param', fileParam), async (c) => {
    const { recordId, fileId } = c.req.valid('param');
    const opened = await service(c).openFile(...at(c), recordId, fileId);
    if (!opened) throw new NotFoundError();
    const headers: Record<string, string> = {
      'Content-Type': opened.row.contentType,
      'Content-Disposition': `inline; filename="${opened.row.fileName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': FILE_CATEGORIES.waste_file.cacheControl,
      ETag: opened.etag,
    };
    if (c.req.header('if-none-match') === opened.etag) {
      void opened.body.cancel();
      return c.body(null, 304, headers);
    }
    return c.body(opened.body, 200, {
      ...headers,
      'Content-Length': String(opened.row.sizeBytes),
    });
  })
  .delete(`${RECORD}/files/:fileId`, signedIn, waste, validate('param', fileParam), async (c) => {
    const { recordId, fileId } = c.req.valid('param');
    return ok(c, await service(c).removeFile(...at(c), recordId, fileId));
  });
