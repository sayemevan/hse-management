import {
  assignEquipmentRequestSchema,
  endEquipmentAssignmentRequestSchema,
  EQUIPMENT_LIMITS,
  equipmentCategoryRequestSchema,
  equipmentCertificateRequestSchema,
  equipmentHistoryQuerySchema,
  equipmentHoldActionRequestSchema,
  equipmentListQuerySchema,
  equipmentMaintenanceRequestSchema,
  type EquipmentPackDto,
  equipmentPlaceRequestSchema,
  equipmentReasonRequestSchema,
  equipmentRegisterQuerySchema,
  equipmentScheduleRequestSchema,
  equipmentVersionRequestSchema,
  registerEquipmentRequestSchema,
  releaseHoldRequestSchema,
  reportUnsafeRequestSchema,
  retireEquipmentRequestSchema,
  updateEquipmentRequestSchema,
  updateEquipmentScheduleRequestSchema,
} from '@hse/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import { requestMeta } from '../../core/http/request-meta';
import { created, ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { sha256Hex } from '../../core/security/secure-token';
import { createDatabase } from '../../database/client';
import { FILE_CATEGORIES } from '../../platform/file-storage';
import {
  permissionResolverFor,
  requireCompanyPermission,
  validateIdentitySession,
} from '../identity';
import { currentProject, requireProjectPermission } from '../project';
import type { EquipmentProject, EquipmentScope } from './equipment-context';
import { EquipmentService } from './equipment.service';
import { EquipmentHoldService, HOLD_FILES_MAX } from './hold.service';

const signedIn = authenticate(validateIdentitySession);
const onProject = requireProjectPermission('projects.view');
const settings = requireCompanyPermission('equipment.settings.manage');
const register = requireCompanyPermission('equipment.manage');
const idParam = z.object({ id: z.uuid() });
const itemParam = z.object({ equipmentId: z.uuid() });
const recordParam = z.object({ equipmentId: z.uuid(), recordId: z.uuid() });
const lookupQuery = z.object({
  code: z.string().trim().min(1).max(EQUIPMENT_LIMITS.codeMax),
});

function tenantOf(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

function service(c: Context<AppEnv>): EquipmentService {
  return new EquipmentService({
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

/** `/api/v1/equipment-settings` — categories (US-095, O-264). */
export const equipmentSettingsRoutes = new Hono<AppEnv>()
  .get('/categories', signedIn, settings, async (c) => {
    const s = service(c);
    const categories = await s.catalogue.categories(tenantOf(c).id);
    return ok(c, {
      categories,
      templates: await s.catalogue.templateOptions(tenantOf(c).id),
    });
  })
  .post(
    '/categories',
    signedIn,
    settings,
    validate('json', equipmentCategoryRequestSchema),
    async (c) =>
      created(
        c,
        await service(c).catalogue.createCategory(
          tenantOf(c),
          c.get('principal'),
          c.req.valid('json'),
        ),
      ),
  )
  .patch(
    '/categories/:id',
    signedIn,
    settings,
    validate('param', idParam),
    validate('json', equipmentCategoryRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).catalogue.updateCategory(
          tenantOf(c),
          c.get('principal'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
      ),
  )
  .post('/categories/:id/retire', signedIn, settings, validate('param', idParam), async (c) =>
    ok(
      c,
      await service(c).catalogue.setStatus(
        tenantOf(c),
        c.get('principal'),
        c.req.valid('param').id,
        'retired',
      ),
    ),
  )
  .post('/categories/:id/reactivate', signedIn, settings, validate('param', idParam), async (c) =>
    ok(
      c,
      await service(c).catalogue.setStatus(
        tenantOf(c),
        c.get('principal'),
        c.req.valid('param').id,
        'active',
      ),
    ),
  );

type Origin = (c: Context<AppEnv>) => EquipmentProject | null;

/**
 * Everything about one item, the same from a project (`/projects/{id}/equipment/{equipmentId}`)
 * and from the company register (`/equipment/{equipmentId}`): only the way in differs. Every
 * change answers with the whole item.
 */
function itemRoutes(
  routes: Hono<AppEnv>,
  item: string,
  guard: typeof onProject,
  origin: Origin,
): Hono<AppEnv> {
  const detail = async (c: Context<AppEnv>, id: string, status: 'ok' | 'created' = 'ok') => {
    const dto = await service(c).detail(tenantOf(c), origin(c), c.get('principal'), id);
    return status === 'created' ? created(c, dto) : ok(c, dto);
  };
  const scopeFor = (
    c: Context<AppEnv>,
    s: EquipmentService,
    need: 'manage' | 'report' | 'release',
    id: string,
  ): Promise<EquipmentScope> => s.ctx.loadFor(need, tenantOf(c), origin(c), c.get('principal'), id);

  return (
    routes
      .get(item, signedIn, guard, validate('param', itemParam), async (c) =>
        detail(c, c.req.valid('param').equipmentId),
      )
      .patch(
        item,
        signedIn,
        guard,
        validate('param', itemParam),
        validate('json', updateEquipmentRequestSchema),
        async (c) =>
          ok(
            c,
            await service(c).update(
              tenantOf(c),
              origin(c),
              c.get('principal'),
              c.req.valid('param').equipmentId,
              c.req.valid('json'),
            ),
          ),
      )
      .get(`${item}/inspections`, signedIn, guard, validate('param', itemParam), async (c) =>
        ok(
          c,
          await service(c).inspections(
            tenantOf(c),
            origin(c),
            c.get('principal'),
            c.req.valid('param').equipmentId,
          ),
        ),
      )
      .get(
        `${item}/history`,
        signedIn,
        guard,
        validate('param', itemParam),
        validate('query', equipmentHistoryQuerySchema),
        async (c) =>
          ok(
            c,
            await service(c).history(
              tenantOf(c),
              origin(c),
              c.get('principal'),
              c.req.valid('param').equipmentId,
              c.req.valid('query'),
            ),
          ),
      )
      .post(`${item}/files`, signedIn, guard, validate('param', itemParam), async (c) =>
        created(
          c,
          await service(c).addPhoto(
            tenantOf(c),
            origin(c),
            c.get('principal'),
            c.req.valid('param').equipmentId,
            await uploadOf(c),
          ),
        ),
      )
      .get(
        `${item}/files/:recordId`,
        signedIn,
        guard,
        validate('param', recordParam),
        async (c) => {
          const { equipmentId, recordId } = c.req.valid('param');
          const opened = await service(c).openFile(
            tenantOf(c),
            origin(c),
            c.get('principal'),
            equipmentId,
            recordId,
          );
          if (!opened) throw new NotFoundError();
          const headers: Record<string, string> = {
            'Content-Type': opened.row.contentType,
            'Content-Disposition': `inline; filename="${opened.row.fileName}"`,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': FILE_CATEGORIES.equipment_file.cacheControl,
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
        },
      )
      .delete(
        `${item}/files/:recordId`,
        signedIn,
        guard,
        validate('param', recordParam),
        async (c) => {
          const { equipmentId, recordId } = c.req.valid('param');
          return ok(
            c,
            await service(c).removePhoto(
              tenantOf(c),
              origin(c),
              c.get('principal'),
              equipmentId,
              recordId,
            ),
          );
        },
      )
      // US-097
      .post(
        `${item}/schedules`,
        signedIn,
        guard,
        validate('param', itemParam),
        validate('json', equipmentScheduleRequestSchema),
        async (c) => {
          const s = service(c);
          const { equipmentId } = c.req.valid('param');
          await s.records.addSchedule(
            await scopeFor(c, s, 'manage', equipmentId),
            c.req.valid('json'),
          );
          return detail(c, equipmentId, 'created');
        },
      )
      .patch(
        `${item}/schedules/:recordId`,
        signedIn,
        guard,
        validate('param', recordParam),
        validate('json', updateEquipmentScheduleRequestSchema),
        async (c) => {
          const s = service(c);
          const { equipmentId, recordId } = c.req.valid('param');
          await s.records.changeSchedule(
            await scopeFor(c, s, 'manage', equipmentId),
            recordId,
            c.req.valid('json'),
          );
          return detail(c, equipmentId);
        },
      )
      .post(
        `${item}/schedules/:recordId/stop`,
        signedIn,
        guard,
        validate('param', recordParam),
        async (c) => {
          const s = service(c);
          const { equipmentId, recordId } = c.req.valid('param');
          await s.records.stopSchedule(await scopeFor(c, s, 'manage', equipmentId), recordId);
          return detail(c, equipmentId);
        },
      )
      // US-099
      .post(
        `${item}/certificates`,
        signedIn,
        guard,
        validate('param', itemParam),
        validate('json', equipmentCertificateRequestSchema),
        async (c) => {
          const s = service(c);
          const { equipmentId } = c.req.valid('param');
          const id = await s.records.addCertificate(
            await scopeFor(c, s, 'manage', equipmentId),
            c.req.valid('json'),
          );
          return created(c, { id });
        },
      )
      .post(
        `${item}/certificates/:recordId/renew`,
        signedIn,
        guard,
        validate('param', recordParam),
        validate('json', equipmentCertificateRequestSchema),
        async (c) => {
          const s = service(c);
          const { equipmentId, recordId } = c.req.valid('param');
          const id = await s.records.addCertificate(
            await scopeFor(c, s, 'manage', equipmentId),
            c.req.valid('json'),
            recordId,
          );
          return created(c, { id });
        },
      )
      .post(
        `${item}/certificates/:recordId/void`,
        signedIn,
        guard,
        validate('param', recordParam),
        validate('json', equipmentReasonRequestSchema),
        async (c) => {
          const s = service(c);
          const { equipmentId, recordId } = c.req.valid('param');
          await s.records.voidCertificate(
            await scopeFor(c, s, 'manage', equipmentId),
            recordId,
            c.req.valid('json').reason,
          );
          return detail(c, equipmentId);
        },
      )
      .post(
        `${item}/certificates/:recordId/file`,
        signedIn,
        guard,
        validate('param', recordParam),
        async (c) => {
          const s = service(c);
          const { equipmentId, recordId } = c.req.valid('param');
          const scope = await scopeFor(c, s, 'manage', equipmentId);
          const row = await s.records.openCertificate(scope, recordId);
          await s.attach(
            scope,
            { kind: 'certificate', id: recordId, max: 1 },
            await uploadOf(c),
            s.ctx.record(s.ctx.of(scope), 'equipment.certificate_file_added', {
              newValue: { certificateId: recordId },
              snapshot: { certificateType: row.typeName ?? row.type },
            }),
          );
          return detail(c, equipmentId, 'created');
        },
      )
      // US-098
      .post(
        `${item}/maintenance`,
        signedIn,
        guard,
        validate('param', itemParam),
        validate('json', equipmentMaintenanceRequestSchema),
        async (c) => {
          const s = service(c);
          const { equipmentId } = c.req.valid('param');
          const id = await s.records.addMaintenance(
            await scopeFor(c, s, 'manage', equipmentId),
            c.req.valid('json'),
          );
          return created(c, { id });
        },
      )
      .post(
        `${item}/maintenance/:recordId/files`,
        signedIn,
        guard,
        validate('param', recordParam),
        async (c) => {
          const s = service(c);
          const { equipmentId, recordId } = c.req.valid('param');
          const scope = await scopeFor(c, s, 'manage', equipmentId);
          await s.records.maintenance(scope, recordId);
          const upload = await uploadOf(c);
          await s.attach(
            scope,
            {
              kind: 'maintenance',
              id: recordId,
              max: EQUIPMENT_LIMITS.filesMax,
            },
            upload,
            s.ctx.record(s.ctx.of(scope), 'equipment.file_added', {
              newValue: { maintenanceId: recordId, size: upload.size },
            }),
          );
          return detail(c, equipmentId, 'created');
        },
      )
      .post(
        `${item}/maintenance/:recordId/void`,
        signedIn,
        guard,
        validate('param', recordParam),
        validate('json', equipmentReasonRequestSchema),
        async (c) => {
          const s = service(c);
          const { equipmentId, recordId } = c.req.valid('param');
          await s.records.voidMaintenance(
            await scopeFor(c, s, 'manage', equipmentId),
            recordId,
            c.req.valid('json').reason,
          );
          return detail(c, equipmentId);
        },
      )
      // US-100
      .get(
        `${item}/holds/:recordId/evidence`,
        signedIn,
        guard,
        validate('param', recordParam),
        async (c) => {
          const s = service(c);
          const { equipmentId, recordId } = c.req.valid('param');
          const scope = await s.ctx.load(tenantOf(c), origin(c), c.get('principal'), equipmentId);
          return ok(c, await new EquipmentHoldService(s.ctx).evidence(scope, recordId));
        },
      )
      .post(
        `${item}/holds/:recordId/release`,
        signedIn,
        guard,
        validate('param', recordParam),
        validate('json', releaseHoldRequestSchema),
        async (c) => {
          const s = service(c);
          const { equipmentId, recordId } = c.req.valid('param');
          await new EquipmentHoldService(s.ctx).release(
            await scopeFor(c, s, 'release', equipmentId),
            recordId,
            c.req.valid('json'),
          );
          return detail(c, equipmentId);
        },
      )
  );
}

/** `/api/v1/equipment` — the company register (O-283), for `equipment.manage`. */
export const equipmentRoutes = itemRoutes(
  new Hono<AppEnv>()
    .get('/', signedIn, register, validate('query', equipmentRegisterQuerySchema), async (c) =>
      ok(c, await service(c).register(tenantOf(c), c.req.valid('query'))),
    )
    .get('/options', signedIn, register, async (c) =>
      ok(c, await service(c).options(tenantOf(c), null, c.get('principal'))),
    ),
  '/:equipmentId',
  register,
  () => null,
)
  .post(
    '/:equipmentId/retire',
    signedIn,
    register,
    validate('param', itemParam),
    validate('json', retireEquipmentRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).retire(
          tenantOf(c),
          c.get('principal'),
          c.req.valid('param').equipmentId,
          c.req.valid('json'),
        ),
      ),
  )
  .post(
    '/:equipmentId/reactivate',
    signedIn,
    register,
    validate('param', itemParam),
    validate('json', equipmentVersionRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).reactivate(
          tenantOf(c),
          c.get('principal'),
          c.req.valid('param').equipmentId,
          c.req.valid('json').version,
        ),
      ),
  );

const P = '/:id/equipment';
const ITEM = `${P}/:equipmentId`;

/** `/api/v1/projects/{id}/equipment` — PLT-40, US-095 – US-100. */
export const projectEquipmentRoutes = itemRoutes(
  new Hono<AppEnv>()
    .get(P, signedIn, onProject, validate('query', equipmentListQuerySchema), async (c) =>
      ok(
        c,
        await service(c).list(
          tenantOf(c),
          currentProject(c),
          c.get('principal'),
          c.req.valid('query'),
        ),
      ),
    )
    .post(P, signedIn, onProject, validate('json', registerEquipmentRequestSchema), async (c) =>
      created(
        c,
        await service(c).create(
          tenantOf(c),
          currentProject(c),
          c.get('principal'),
          c.req.valid('json'),
        ),
      ),
    )
    .get(`${P}/counts`, signedIn, onProject, async (c) =>
      ok(c, await service(c).counts(tenantOf(c), currentProject(c), c.get('principal'))),
    )
    .get(`${P}/options`, signedIn, onProject, async (c) =>
      ok(c, await service(c).options(tenantOf(c), currentProject(c), c.get('principal'))),
    )
    .get(`${P}/lookup`, signedIn, onProject, validate('query', lookupQuery), async (c) =>
      ok(
        c,
        await service(c).lookup(
          tenantOf(c),
          currentProject(c),
          c.get('principal'),
          c.req.valid('query').code,
        ),
      ),
    )
    .get(`${P}/offline-pack`, signedIn, onProject, async (c) => {
      const items = await service(c).pack(tenantOf(c), currentProject(c), c.get('principal'));
      // The ETag covers the content only, so an unchanged pack answers 304 (PLT-26 FR-4).
      const etag = `"${(await sha256Hex(JSON.stringify(items))).slice(0, 32)}"`;
      const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' };
      if (c.req.header('if-none-match') === etag) return c.body(null, 304, headers);
      const body: EquipmentPackDto = { items, generatedAt: Date.now() };
      for (const [name, value] of Object.entries(headers)) c.header(name, value);
      return ok(c, body);
    })
    .post(
      `${P}/assign`,
      signedIn,
      onProject,
      validate('json', assignEquipmentRequestSchema),
      async (c) =>
        created(
          c,
          await service(c).assign(
            tenantOf(c),
            currentProject(c),
            c.get('principal'),
            c.req.valid('json'),
          ),
        ),
    ),
  ITEM,
  onProject,
  (c) => currentProject(c),
)
  .patch(
    `${ITEM}/assignment`,
    signedIn,
    onProject,
    validate('param', itemParam),
    validate('json', equipmentPlaceRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).changePlace(
          tenantOf(c),
          currentProject(c),
          c.get('principal'),
          c.req.valid('param').equipmentId,
          c.req.valid('json').place,
        ),
      ),
  )
  .post(
    `${ITEM}/end-assignment`,
    signedIn,
    onProject,
    validate('param', itemParam),
    validate('json', endEquipmentAssignmentRequestSchema),
    async (c) => {
      await service(c).endAssignment(
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        c.req.valid('param').equipmentId,
        c.req.valid('json').toOn,
      );
      // The reader may no longer see the item here.
      return c.body(null, 204);
    },
  )
  .post(
    `${ITEM}/report-unsafe`,
    signedIn,
    onProject,
    validate('param', itemParam),
    validate('json', reportUnsafeRequestSchema),
    async (c) => {
      const s = service(c);
      const scope = await s.ctx.loadFor(
        'report',
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        c.req.valid('param').equipmentId,
      );
      const id = await new EquipmentHoldService(s.ctx).report(
        scope,
        c.req.valid('json').description,
      );
      return created(c, { id });
    },
  )
  .post(
    `${ITEM}/holds/:recordId/files`,
    signedIn,
    onProject,
    validate('param', recordParam),
    async (c) => {
      const s = service(c);
      const { equipmentId, recordId } = c.req.valid('param');
      const scope = await s.ctx.loadFor(
        'report',
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        equipmentId,
      );
      const hold = await new EquipmentHoldService(s.ctx).openHold(scope, recordId);
      // Photos belong to a report: its author or an equipment manager adds them.
      if (hold.kind !== 'reported_unsafe') throw new NotFoundError();
      if (hold.openedBy !== scope.principal.userId && !scope.access.manage)
        throw new ForbiddenError();
      const upload = await uploadOf(c);
      await s.attach(
        scope,
        { kind: 'hold', id: recordId, max: HOLD_FILES_MAX },
        upload,
        s.ctx.record(s.ctx.of(scope), 'equipment.file_added', {
          newValue: { holdId: recordId, size: upload.size },
        }),
      );
      return created(
        c,
        await s.detail(scope.tenant, currentProject(c), scope.principal, equipmentId),
      );
    },
  )
  .post(
    `${ITEM}/holds/:recordId/actions`,
    signedIn,
    onProject,
    validate('param', recordParam),
    validate('json', equipmentHoldActionRequestSchema),
    async (c) => {
      const s = service(c);
      const { equipmentId, recordId } = c.req.valid('param');
      const scope = await s.ctx.load(
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        equipmentId,
      );
      await new EquipmentHoldService(s.ctx).raiseAction(scope, recordId, c.req.valid('json'));
      return created(
        c,
        await s.detail(scope.tenant, currentProject(c), scope.principal, equipmentId),
      );
    },
  );
