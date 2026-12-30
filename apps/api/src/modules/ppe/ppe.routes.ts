import {
  ppeAdjustmentRequestSchema,
  ppeCategoryRequestSchema,
  ppeIssueListQuerySchema,
  ppeIssueRequestSchema,
  ppeItemRequestSchema,
  ppeReceiptRequestSchema,
  ppeReplaceRequestSchema,
  ppeReturnRequestSchema,
  ppeThresholdRequestSchema,
  ppeVoidRequestSchema,
  ppeWriteOffRequestSchema,
  updatePpeCategoryRequestSchema,
  updatePpeItemRequestSchema,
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
import { permissionResolverFor, requireCompanyPermission, validateIdentitySession } from '../identity';
import { currentProject, requireProjectPermission } from '../project';
import { PpeService } from './ppe.service';

const signedIn = authenticate(validateIdentitySession);
const onProject = requireProjectPermission('projects.view');
const settings = requireCompanyPermission('ppe.settings.manage');
const idParam = z.object({ id: z.uuid() });
const stockParam = z.object({ id: z.uuid(), stockId: z.uuid() });
const movementParam = z.object({ id: z.uuid(), movementId: z.uuid() });
const issueParam = z.object({ id: z.uuid(), issueId: z.uuid() });
const memberParam = z.object({ id: z.uuid(), memberId: z.uuid() });
const workerQuery = z.object({ search: z.string().trim().max(100).optional(), date: z.iso.date() });

function tenantOf(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

function service(c: Context<AppEnv>): PpeService {
  return new PpeService({
    db: createDatabase(c.env.DB),
    meta: requestMeta(c),
    clock: Date.now,
    bucket: c.env.FILES,
    resolver: permissionResolverFor(c),
  });
}

async function uploadOf(c: Context<AppEnv>): Promise<File> {
  const form = await c.req.formData().catch(() => null);
  const upload = form?.get('file');
  if (!(upload instanceof File)) throw new ValidationError([{ path: 'file', message: 'required' }]);
  return upload;
}

/** `/api/v1/ppe-settings` — categories and the catalogue (US-091). */
export const ppeSettingsRoutes = new Hono<AppEnv>()
  .get('/categories', signedIn, settings, async (c) => ok(c, await service(c).catalogue.categories(tenantOf(c).id)))
  .post('/categories', signedIn, settings, validate('json', ppeCategoryRequestSchema), async (c) =>
    created(c, await service(c).catalogue.createCategory(tenantOf(c), c.get('principal'), c.req.valid('json'))),
  )
  .patch(
    '/categories/:id',
    signedIn,
    settings,
    validate('param', idParam),
    validate('json', updatePpeCategoryRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).catalogue.updateCategory(tenantOf(c), c.get('principal'), c.req.valid('param').id, c.req.valid('json')),
      ),
  )
  .post('/categories/:id/retire', signedIn, settings, validate('param', idParam), async (c) =>
    ok(c, await service(c).catalogue.setCategoryStatus(tenantOf(c), c.get('principal'), c.req.valid('param').id, 'retired')),
  )
  .post('/categories/:id/reactivate', signedIn, settings, validate('param', idParam), async (c) =>
    ok(c, await service(c).catalogue.setCategoryStatus(tenantOf(c), c.get('principal'), c.req.valid('param').id, 'active')),
  )
  .get('/items', signedIn, settings, async (c) => ok(c, await service(c).catalogue.items(tenantOf(c).id)))
  .post('/items', signedIn, settings, validate('json', ppeItemRequestSchema), async (c) =>
    created(c, await service(c).catalogue.createItem(tenantOf(c), c.get('principal'), c.req.valid('json'))),
  )
  .patch('/items/:id', signedIn, settings, validate('param', idParam), validate('json', updatePpeItemRequestSchema), async (c) =>
    ok(c, await service(c).catalogue.updateItem(tenantOf(c), c.get('principal'), c.req.valid('param').id, c.req.valid('json'))),
  )
  .post('/items/:id/retire', signedIn, settings, validate('param', idParam), async (c) =>
    ok(c, await service(c).catalogue.setItemStatus(tenantOf(c), c.get('principal'), c.req.valid('param').id, 'retired')),
  )
  .post('/items/:id/reactivate', signedIn, settings, validate('param', idParam), async (c) =>
    ok(c, await service(c).catalogue.setItemStatus(tenantOf(c), c.get('principal'), c.req.valid('param').id, 'active')),
  );

const P = '/:id/ppe';

/** `/api/v1/projects/{id}/ppe` — PLT-38, US-091 – US-094. */
export const projectPpeRoutes = new Hono<AppEnv>()
  .get(`${P}/access`, signedIn, onProject, async (c) =>
    ok(c, await service(c).access(c.get('principal'), tenantOf(c).id, currentProject(c).id)),
  )
  .get(`${P}/catalogue`, signedIn, onProject, async (c) =>
    ok(c, await service(c).catalogueOptions(tenantOf(c), currentProject(c), c.get('principal'))),
  )
  .get(`${P}/counts`, signedIn, onProject, async (c) => {
    const s = service(c);
    await s.access(c.get('principal'), tenantOf(c).id, currentProject(c).id).then((a) => {
      if (!a.view) throw new NotFoundError();
    });
    return ok(c, await s.counts(tenantOf(c), currentProject(c)));
  })
  .get(`${P}/stock`, signedIn, onProject, async (c) => ok(c, await service(c).stock(tenantOf(c), currentProject(c), c.get('principal'))))
  .post(`${P}/stock/receipts`, signedIn, onProject, validate('json', ppeReceiptRequestSchema), async (c) =>
    created(c, await service(c).receive(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('json'))),
  )
  .post(`${P}/stock/adjustments`, signedIn, onProject, validate('json', ppeAdjustmentRequestSchema), async (c) =>
    ok(c, await service(c).adjust(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('json'))),
  )
  .post(`${P}/stock/write-offs`, signedIn, onProject, validate('json', ppeWriteOffRequestSchema), async (c) =>
    ok(c, await service(c).adjust(tenantOf(c), currentProject(c), c.get('principal'), { ...c.req.valid('json'), writeOff: true })),
  )
  .patch(`${P}/stock/:stockId`, signedIn, onProject, validate('param', stockParam), validate('json', ppeThresholdRequestSchema), async (c) =>
    ok(
      c,
      await service(c).setThreshold(
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        c.req.valid('param').stockId,
        c.req.valid('json').threshold,
      ),
    ),
  )
  .get(`${P}/stock/:stockId/movements`, signedIn, onProject, validate('param', stockParam), async (c) =>
    ok(c, await service(c).movements(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').stockId)),
  )
  .post(`${P}/stock/movements/:movementId/files`, signedIn, onProject, validate('param', movementParam), async (c) =>
    created(
      c,
      await service(c).addReceiptFile(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').movementId, await uploadOf(c)),
    ),
  )
  .get(`${P}/worker-options`, signedIn, onProject, validate('query', workerQuery), async (c) => {
    const { search, date } = c.req.valid('query');
    return ok(c, await service(c).workerOptions(tenantOf(c), currentProject(c), c.get('principal'), search ?? '', date));
  })
  .get(`${P}/issues`, signedIn, onProject, validate('query', ppeIssueListQuerySchema), async (c) =>
    ok(c, await service(c).issues(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('query'))),
  )
  .post(`${P}/issues`, signedIn, onProject, validate('json', ppeIssueRequestSchema), async (c) =>
    created(c, await service(c).issue(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('json'))),
  )
  .post(`${P}/issues/:issueId/receipt`, signedIn, onProject, validate('param', issueParam), async (c) =>
    ok(
      c,
      await service(c).addReceipt(
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        c.req.valid('param').issueId,
        await uploadOf(c),
        c.req.header('user-agent') ?? null,
      ),
    ),
  )
  .get(`${P}/issues/:issueId/receipt`, signedIn, onProject, validate('param', issueParam), async (c) => {
    const opened = await service(c).openReceipt(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').issueId);
    if (!opened) throw new NotFoundError();
    const headers: Record<string, string> = {
      'Content-Type': opened.row.contentType,
      'Content-Disposition': `inline; filename="${opened.row.fileName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': FILE_CATEGORIES.ppe_signature.cacheControl,
      ETag: opened.etag,
    };
    if (c.req.header('if-none-match') === opened.etag) {
      void opened.body.cancel();
      return c.body(null, 304, headers);
    }
    return c.body(opened.body, 200, { ...headers, 'Content-Length': String(opened.row.sizeBytes) });
  })
  .post(`${P}/issues/:issueId/files`, signedIn, onProject, validate('param', issueParam), async (c) =>
    created(
      c,
      await service(c).addIssueFile(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').issueId, await uploadOf(c)),
    ),
  )
  .post(`${P}/issues/:issueId/return`, signedIn, onProject, validate('param', issueParam), validate('json', ppeReturnRequestSchema), async (c) =>
    ok(
      c,
      await service(c).returnIssue(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').issueId, c.req.valid('json')),
    ),
  )
  .post(`${P}/issues/:issueId/replace`, signedIn, onProject, validate('param', issueParam), validate('json', ppeReplaceRequestSchema), async (c) =>
    created(
      c,
      await service(c).replace(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').issueId, c.req.valid('json')),
    ),
  )
  .post(`${P}/issues/:issueId/void`, signedIn, onProject, validate('param', issueParam), validate('json', ppeVoidRequestSchema), async (c) =>
    ok(
      c,
      await service(c).voidIssue(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').issueId, c.req.valid('json')),
    ),
  )
  .get(`${P}/workers`, signedIn, onProject, async (c) =>
    ok(c, await service(c).workers(tenantOf(c), currentProject(c), c.get('principal'))),
  )
  .get(`${P}/workers/:memberId`, signedIn, onProject, validate('param', memberParam), async (c) =>
    ok(c, await service(c).worker(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').memberId)),
  );

/** `/api/v1/me/ppe` (T-126): the signed-in user's own PPE, no project permission needed. */
export const ppeMeRoutes = new Hono<AppEnv>().get('/ppe', signedIn, async (c) =>
  ok(c, await service(c).mine(tenantOf(c), c.get('principal'))),
);
