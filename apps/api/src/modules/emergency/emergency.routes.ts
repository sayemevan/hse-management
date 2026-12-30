import {
  addParticipantsRequestSchema,
  confirmPlanRequestSchema,
  contactOrderRequestSchema,
  contactRequestSchema,
  copyContactsRequestSchema,
  createDrillRequestSchema,
  createPlanRequestSchema,
  drillListQuerySchema,
  drillTransitionRequestSchema,
  emergencyEquipmentQuerySchema,
  type EmergencyPackDto,
  improvementRequestSchema,
  planTransitionRequestSchema,
  recordActionRequestSchema,
  removeContactQuerySchema,
  responseEntryRequestSchema,
  responseListQuerySchema,
  responseTransitionRequestSchema,
  savePlanRequestSchema,
  startResponseRequestSchema,
  updateDrillRequestSchema,
  updateImprovementRequestSchema,
  updateParticipantRequestSchema,
  updateResponseRequestSchema,
} from '@hse/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import { NotFoundError, ValidationError } from '../../core/errors/app-error';
import { requestMeta } from '../../core/http/request-meta';
import { created, ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { sha256Hex } from '../../core/security/secure-token';
import { createDatabase } from '../../database/client';
import { FILE_CATEGORIES, type OpenedFile } from '../../platform/file-storage';
import { permissionResolverFor, validateIdentitySession } from '../identity';
import { currentProject, requireProjectPermission } from '../project';
import { ContactService } from './contact.service';
import { DrillService } from './drill.service';
import { EmergencyContext, type EmergencyScope } from './emergency-context';
import { OverviewService } from './overview.service';
import { PlanService } from './plan.service';
import { ResponseService } from './response.service';

const signedIn = authenticate(validateIdentitySession);
const guard = requireProjectPermission('projects.emergency.view');
const P = '/:id/emergency';
const contactParam = z.object({ contactId: z.uuid() });
const revisionParam = z.object({ revisionId: z.uuid() });
const recordParam = z.object({ recordId: z.uuid() });
const participantParam = z.object({ recordId: z.uuid(), participantId: z.uuid() });
const improvementParam = z.object({ recordId: z.uuid(), improvementId: z.uuid() });
const fileParam = z.object({ recordId: z.uuid(), fileId: z.uuid() });
const searchQuery = z.object({ search: z.string().trim().max(100).default('') });
const afterQuery = z.object({ after: z.coerce.number().int().min(0).optional() });

interface Request {
  ctx: EmergencyContext;
  scope: EmergencyScope;
}

async function open(c: Context<AppEnv>): Promise<Request> {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  const ctx = new EmergencyContext({
    db: createDatabase(c.env.DB),
    meta: requestMeta(c),
    clock: Date.now,
    bucket: c.env.FILES,
    resolver: permissionResolverFor(c),
  });
  return { ctx, scope: await ctx.scope(tenant.company, currentProject(c), c.get('principal')) };
}

async function uploadOf(c: Context<AppEnv>): Promise<File> {
  const form = await c.req.formData().catch(() => null);
  const upload = form?.get('file');
  if (!(upload instanceof File)) throw new ValidationError([{ path: 'file', message: 'required' }]);
  return upload;
}

function sendFile(c: Context<AppEnv>, opened: OpenedFile | null) {
  if (!opened) throw new NotFoundError();
  const headers: Record<string, string> = {
    'Content-Type': opened.row.contentType,
    'Content-Disposition': `inline; filename="${opened.row.fileName}"`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': FILE_CATEGORIES.emergency_file.cacheControl,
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
}

/** The tab, its offline pack and the equipment list — PLT-42, US-108. */
const overviewRoutes = new Hono<AppEnv>()
  .get(P, signedIn, guard, async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, await new OverviewService(ctx).overview(scope));
  })
  .get(`${P}/offline-pack`, signedIn, guard, async (c) => {
    const { ctx, scope } = await open(c);
    const pack = await new OverviewService(ctx).pack(scope);
    // The ETag covers the content only, so an unchanged pack answers 304 (PLT-26 FR-4).
    const etag = `"${(await sha256Hex(JSON.stringify(pack))).slice(0, 32)}"`;
    const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' };
    if (c.req.header('if-none-match') === etag) return c.body(null, 304, headers);
    const body: EmergencyPackDto = { ...pack, generatedAt: Date.now() };
    for (const [name, value] of Object.entries(headers)) c.header(name, value);
    return ok(c, body);
  })
  .get(
    `${P}/equipment`,
    signedIn,
    guard,
    validate('query', emergencyEquipmentQuerySchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(c, await new OverviewService(ctx).equipment(scope, c.req.valid('query')));
    },
  );

/** US-106. Every change answers with the whole list, in its order. */
const contactRoutes = new Hono<AppEnv>()
  .get(`${P}/contacts`, signedIn, guard, async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, { items: await new ContactService(ctx).list(scope) });
  })
  .get(`${P}/contacts/people`, signedIn, guard, validate('query', searchQuery), async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, {
      items: await new ContactService(ctx).options(scope, c.req.valid('query').search),
    });
  })
  .post(`${P}/contacts`, signedIn, guard, validate('json', contactRequestSchema), async (c) => {
    const { ctx, scope } = await open(c);
    return created(c, { items: await new ContactService(ctx).add(scope, c.req.valid('json')) });
  })
  .put(
    `${P}/contacts/order`,
    signedIn,
    guard,
    validate('json', contactOrderRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(c, { items: await new ContactService(ctx).reorder(scope, c.req.valid('json')) });
    },
  )
  .post(
    `${P}/contacts/copy`,
    signedIn,
    guard,
    validate('json', copyContactsRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return created(c, { items: await new ContactService(ctx).copy(scope, c.req.valid('json')) });
    },
  )
  .patch(
    `${P}/contacts/:contactId`,
    signedIn,
    guard,
    validate('param', contactParam),
    validate('json', contactRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(c, {
        items: await new ContactService(ctx).update(
          scope,
          c.req.valid('param').contactId,
          c.req.valid('json'),
        ),
      });
    },
  )
  .delete(
    `${P}/contacts/:contactId`,
    signedIn,
    guard,
    validate('param', contactParam),
    validate('query', removeContactQuerySchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(c, {
        items: await new ContactService(ctx).remove(
          scope,
          c.req.valid('param').contactId,
          c.req.valid('query').version,
        ),
      });
    },
  );

const REVISION = `${P}/plan/:revisionId`;
const revisionFileParam = z.object({ revisionId: z.uuid(), fileId: z.uuid() });

/** US-107. */
const planRoutes = new Hono<AppEnv>()
  .get(`${P}/plan`, signedIn, guard, async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, await new PlanService(ctx).page(scope));
  })
  .post(`${P}/plan`, signedIn, guard, validate('json', createPlanRequestSchema), async (c) => {
    const { ctx, scope } = await open(c);
    return created(c, await new PlanService(ctx).create(scope, c.req.valid('json')));
  })
  .get(REVISION, signedIn, guard, validate('param', revisionParam), async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, await new PlanService(ctx).detail(scope, c.req.valid('param').revisionId));
  })
  .put(
    REVISION,
    signedIn,
    guard,
    validate('param', revisionParam),
    validate('json', savePlanRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(
        c,
        await new PlanService(ctx).save(
          scope,
          c.req.valid('param').revisionId,
          c.req.valid('json'),
        ),
      );
    },
  )
  .delete(REVISION, signedIn, guard, validate('param', revisionParam), async (c) => {
    const { ctx, scope } = await open(c);
    const service = new PlanService(ctx);
    await service.discard(scope, c.req.valid('param').revisionId);
    return ok(c, await service.page(scope));
  })
  .post(
    `${REVISION}/transitions`,
    signedIn,
    guard,
    validate('param', revisionParam),
    validate('json', planTransitionRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(
        c,
        await new PlanService(ctx).transition(
          scope,
          c.req.valid('param').revisionId,
          c.req.valid('json'),
        ),
      );
    },
  )
  .post(
    `${REVISION}/confirm`,
    signedIn,
    guard,
    validate('param', revisionParam),
    validate('json', confirmPlanRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(
        c,
        await new PlanService(ctx).confirm(
          scope,
          c.req.valid('param').revisionId,
          c.req.valid('json'),
        ),
      );
    },
  )
  .post(`${REVISION}/files`, signedIn, guard, validate('param', revisionParam), async (c) => {
    const { ctx, scope } = await open(c);
    return created(
      c,
      await new PlanService(ctx).addFile(
        scope,
        c.req.valid('param').revisionId,
        await uploadOf(c),
      ),
    );
  })
  .get(
    `${REVISION}/files/:fileId`,
    signedIn,
    guard,
    validate('param', revisionFileParam),
    async (c) => {
      const { ctx, scope } = await open(c);
      const { revisionId, fileId } = c.req.valid('param');
      return sendFile(c, await new PlanService(ctx).openFile(scope, revisionId, fileId));
    },
  )
  .delete(
    `${REVISION}/files/:fileId`,
    signedIn,
    guard,
    validate('param', revisionFileParam),
    async (c) => {
      const { ctx, scope } = await open(c);
      const { revisionId, fileId } = c.req.valid('param');
      return ok(c, await new PlanService(ctx).removeFile(scope, revisionId, fileId));
    },
  );

/** Improvements and files, the same under a drill and under a response log. */
function sharedRoutes(path: string, serviceOf: (ctx: EmergencyContext) => DrillService | ResponseService) {
  const record = `${path}/:recordId`;
  const at = async (c: Context<AppEnv>) => {
    const { ctx, scope } = await open(c);
    return { service: serviceOf(ctx), scope };
  };
  return new Hono<AppEnv>()
    .post(
      `${record}/improvements`,
      signedIn,
      guard,
      validate('param', recordParam),
      validate('json', improvementRequestSchema),
      async (c) => {
        const { service, scope } = await at(c);
        return created(
          c,
          await service.addImprovement(scope, c.req.valid('param').recordId, c.req.valid('json')),
        );
      },
    )
    .patch(
      `${record}/improvements/:improvementId`,
      signedIn,
      guard,
      validate('param', improvementParam),
      validate('json', updateImprovementRequestSchema),
      async (c) => {
        const { service, scope } = await at(c);
        const { recordId, improvementId } = c.req.valid('param');
        return ok(
          c,
          await service.updateImprovement(scope, recordId, improvementId, c.req.valid('json')),
        );
      },
    )
    .delete(
      `${record}/improvements/:improvementId`,
      signedIn,
      guard,
      validate('param', improvementParam),
      async (c) => {
        const { service, scope } = await at(c);
        const { recordId, improvementId } = c.req.valid('param');
        return ok(c, await service.removeImprovement(scope, recordId, improvementId));
      },
    )
    .post(
      `${record}/improvements/:improvementId/actions`,
      signedIn,
      guard,
      validate('param', improvementParam),
      validate('json', recordActionRequestSchema),
      async (c) => {
        const { service, scope } = await at(c);
        const { recordId, improvementId } = c.req.valid('param');
        return created(
          c,
          await service.raiseAction(scope, recordId, improvementId, c.req.valid('json')),
        );
      },
    )
    .post(`${record}/files`, signedIn, guard, validate('param', recordParam), async (c) => {
      const { service, scope } = await at(c);
      return created(
        c,
        await service.addFile(scope, c.req.valid('param').recordId, await uploadOf(c)),
      );
    })
    .get(`${record}/files/:fileId`, signedIn, guard, validate('param', fileParam), async (c) => {
      const { service, scope } = await at(c);
      const { recordId, fileId } = c.req.valid('param');
      return sendFile(c, await service.openFile(scope, recordId, fileId));
    })
    .delete(`${record}/files/:fileId`, signedIn, guard, validate('param', fileParam), async (c) => {
      const { service, scope } = await at(c);
      const { recordId, fileId } = c.req.valid('param');
      return ok(c, await service.removeFile(scope, recordId, fileId));
    });
}

const DRILL = `${P}/drills/:recordId`;

/** US-109. */
const drillRoutes = new Hono<AppEnv>()
  .get(`${P}/drills`, signedIn, guard, validate('query', drillListQuerySchema), async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, await new DrillService(ctx).list(scope, c.req.valid('query')));
  })
  .get(`${P}/drills/options`, signedIn, guard, async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, await new DrillService(ctx).options(scope));
  })
  .post(`${P}/drills`, signedIn, guard, validate('json', createDrillRequestSchema), async (c) => {
    const { ctx, scope } = await open(c);
    return created(c, await new DrillService(ctx).create(scope, c.req.valid('json')));
  })
  .get(DRILL, signedIn, guard, validate('param', recordParam), async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, await new DrillService(ctx).detail(scope, c.req.valid('param').recordId));
  })
  .patch(
    DRILL,
    signedIn,
    guard,
    validate('param', recordParam),
    validate('json', updateDrillRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(
        c,
        await new DrillService(ctx).update(
          scope,
          c.req.valid('param').recordId,
          c.req.valid('json'),
        ),
      );
    },
  )
  .post(
    `${DRILL}/transitions`,
    signedIn,
    guard,
    validate('param', recordParam),
    validate('json', drillTransitionRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(
        c,
        await new DrillService(ctx).transition(
          scope,
          c.req.valid('param').recordId,
          c.req.valid('json'),
        ),
      );
    },
  )
  .get(
    `${DRILL}/crew`,
    signedIn,
    guard,
    validate('param', recordParam),
    validate('query', searchQuery),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(
        c,
        await new DrillService(ctx).crew(
          scope,
          c.req.valid('param').recordId,
          c.req.valid('query').search,
        ),
      );
    },
  )
  .post(
    `${DRILL}/participants`,
    signedIn,
    guard,
    validate('param', recordParam),
    validate('json', addParticipantsRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return created(
        c,
        await new DrillService(ctx).addParticipants(
          scope,
          c.req.valid('param').recordId,
          c.req.valid('json'),
        ),
      );
    },
  )
  .patch(`${DRILL}/participants`, signedIn, guard, validate('param', recordParam), async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, await new DrillService(ctx).markRest(scope, c.req.valid('param').recordId));
  })
  .patch(
    `${DRILL}/participants/:participantId`,
    signedIn,
    guard,
    validate('param', participantParam),
    validate('json', updateParticipantRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      const { recordId, participantId } = c.req.valid('param');
      return ok(
        c,
        await new DrillService(ctx).updateParticipant(
          scope,
          recordId,
          participantId,
          c.req.valid('json'),
        ),
      );
    },
  )
  .delete(
    `${DRILL}/participants/:participantId`,
    signedIn,
    guard,
    validate('param', participantParam),
    async (c) => {
      const { ctx, scope } = await open(c);
      const { recordId, participantId } = c.req.valid('param');
      return ok(c, await new DrillService(ctx).removeParticipant(scope, recordId, participantId));
    },
  );

const RESPONSE = `${P}/responses/:recordId`;

/** US-110. */
const responseRoutes = new Hono<AppEnv>()
  .get(`${P}/responses`, signedIn, guard, validate('query', responseListQuerySchema), async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, await new ResponseService(ctx).list(scope, c.req.valid('query')));
  })
  .post(
    `${P}/responses`,
    signedIn,
    guard,
    validate('json', startResponseRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return created(c, await new ResponseService(ctx).start(scope, c.req.valid('json')));
    },
  )
  .get(RESPONSE, signedIn, guard, validate('param', recordParam), async (c) => {
    const { ctx, scope } = await open(c);
    return ok(c, await new ResponseService(ctx).detail(scope, c.req.valid('param').recordId));
  })
  .patch(
    RESPONSE,
    signedIn,
    guard,
    validate('param', recordParam),
    validate('json', updateResponseRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(
        c,
        await new ResponseService(ctx).update(
          scope,
          c.req.valid('param').recordId,
          c.req.valid('json'),
        ),
      );
    },
  )
  .get(
    `${RESPONSE}/entries`,
    signedIn,
    guard,
    validate('param', recordParam),
    validate('query', afterQuery),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(c, {
        items: await new ResponseService(ctx).entries(
          scope,
          c.req.valid('param').recordId,
          c.req.valid('query').after,
        ),
      });
    },
  )
  .post(
    `${RESPONSE}/entries`,
    signedIn,
    guard,
    validate('param', recordParam),
    validate('json', responseEntryRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return created(c, {
        items: await new ResponseService(ctx).addEntry(
          scope,
          c.req.valid('param').recordId,
          c.req.valid('json'),
        ),
      });
    },
  )
  .post(
    `${RESPONSE}/transitions`,
    signedIn,
    guard,
    validate('param', recordParam),
    validate('json', responseTransitionRequestSchema),
    async (c) => {
      const { ctx, scope } = await open(c);
      return ok(
        c,
        await new ResponseService(ctx).transition(
          scope,
          c.req.valid('param').recordId,
          c.req.valid('json'),
        ),
      );
    },
  );

/** `/api/v1/projects/{id}/emergency…` — PLT-42, US-106 – US-110. */
export const projectEmergencyRoutes = new Hono<AppEnv>()
  .route('/', overviewRoutes)
  .route('/', contactRoutes)
  .route('/', planRoutes)
  .route('/', drillRoutes)
  .route('/', sharedRoutes(`${P}/drills`, (ctx) => new DrillService(ctx)))
  .route('/', responseRoutes)
  .route('/', sharedRoutes(`${P}/responses`, (ctx) => new ResponseService(ctx)));
