import {
  createDocumentRequestSchema,
  createFolderRequestSchema,
  deletedDocumentsQuerySchema,
  deleteDocumentRequestSchema,
  documentAccessRequestSchema,
  documentCategoryRequestSchema,
  documentListQuerySchema,
  moveDocumentsRequestSchema,
  newVersionRequestSchema,
  reuseVersionRequestSchema,
  updateDocumentRequestSchema,
  updateFolderRequestSchema,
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
import { toIssues, validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import { FILE_CATEGORIES } from '../../platform/file-storage';
import {
  permissionResolverFor,
  requireCompanyPermission,
  validateIdentitySession,
} from '../identity';
import { currentProject, requireProjectPermission } from '../project';
import { DocumentContext, type Library } from './document-context';
import { DocumentService } from './document.service';

const signedIn = authenticate(validateIdentitySession);
/** The library checks its own permission: `.manage` includes `.view` (PLT-43). */
const onProject = requireProjectPermission('projects.view');
const settings = requireCompanyPermission('documents.settings.manage');
const mayRestore = requireCompanyPermission('documents.restore');

const idParam = z.object({ id: z.uuid() });
const documentParam = z.object({ documentId: z.uuid() });
const folderParam = z.object({ folderId: z.uuid() });
const versionParam = z.object({ documentId: z.uuid(), versionId: z.uuid() });
const contentQuery = z.object({ download: z.enum(['true', 'false']).optional() });

function tenantOf(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

function service(c: Context<AppEnv>): DocumentService {
  return new DocumentService(
    new DocumentContext({
      db: createDatabase(c.env.DB),
      meta: requestMeta(c),
      clock: Date.now,
      bucket: c.env.FILES,
      resolver: permissionResolverFor(c),
    }),
  );
}

/** The `file` and `data` fields of a multipart request; `data` is the JSON of `schema`. */
async function upload<T extends z.ZodType>(
  c: Context<AppEnv>,
  schema: T,
): Promise<{ file: File; data: z.output<T> }> {
  const form = await c.req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) throw new ValidationError([{ path: 'file', message: 'required' }]);
  let json: unknown;
  try {
    json = JSON.parse(String(form?.get('data') ?? '{}'));
  } catch {
    throw new ValidationError([{ path: 'data', message: 'invalid' }]);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success)
    throw new ValidationError(
      toIssues(parsed.error.issues),
    );
  return { file, data: parsed.data };
}

/** An ASCII name for old software and the full name in UTF-8 (RFC 6266). */
function disposition(kind: 'inline' | 'attachment', name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]+/g, '_').replace(/["\\%]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * The same routes for both libraries (T-152): `base` is '' for the company library and
 * '/:id/documents' for a project.
 */
function libraryRoutes(inProject: boolean): Hono<AppEnv> {
  const base = inProject ? '/:id/documents' : '';
  const guards = inProject ? [signedIn, onProject] : [signedIn];
  const at = (c: Context<AppEnv>): Promise<Library> =>
    service(c).ctx.library(tenantOf(c), inProject ? currentProject(c) : null, c.get('principal'));
  const app = new Hono<AppEnv>();
  const DOCUMENT = `${base}/:documentId`;
  app.use(`${base}/*`, ...guards);

  app.get(base || '/', validate('query', documentListQuerySchema), async (c) =>
    ok(c, await service(c).list(await at(c), c.req.valid('query'))),
  );
  app.post(base || '/', async (c) => {
    const library = await at(c);
    const { file, data } = await upload(c, createDocumentRequestSchema);
    return created(c, await service(c).create(library, data, file));
  });
  app.get(`${base}/options`, async (c) => ok(c, await service(c).options(await at(c))));
  app.get(`${base}/access/options`, async (c) =>
    ok(c, await service(c).accessOptions(await at(c), null)),
  );
  app.get(`${base}/folders`, async (c) =>
    ok(c, { folders: await service(c).folders.list(await at(c)) }),
  );
  app.post(`${base}/folders`, validate('json', createFolderRequestSchema), async (c) =>
    created(c, await service(c).folders.create(await at(c), c.req.valid('json'))),
  );
  app.patch(
    `${base}/folders/:folderId`,
    validate('param', folderParam),
    validate('json', updateFolderRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).folders.update(
          await at(c),
          c.req.valid('param').folderId,
          c.req.valid('json'),
        ),
      ),
  );
  app.delete(`${base}/folders/:folderId`, validate('param', folderParam), async (c) => {
    await service(c).folders.remove(await at(c), c.req.valid('param').folderId);
    return c.body(null, 204);
  });
  app.post(`${base}/move`, validate('json', moveDocumentsRequestSchema), async (c) => {
    await service(c).move(await at(c), c.req.valid('json'));
    return c.body(null, 204);
  });

  app.get(DOCUMENT, validate('param', documentParam), async (c) =>
    ok(c, await service(c).detail(await at(c), c.req.valid('param').documentId)),
  );
  app.patch(
    DOCUMENT,
    validate('param', documentParam),
    validate('json', updateDocumentRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).update(
          await at(c),
          c.req.valid('param').documentId,
          c.req.valid('json'),
        ),
      ),
  );
  app.delete(
    DOCUMENT,
    validate('param', documentParam),
    validate('json', deleteDocumentRequestSchema),
    async (c) => {
      await service(c).remove(await at(c), c.req.valid('param').documentId, c.req.valid('json'));
      return c.body(null, 204);
    },
  );
  app.post(`${DOCUMENT}/versions`, validate('param', documentParam), async (c) => {
    const library = await at(c);
    const { documentId } = c.req.valid('param');
    if (c.req.header('content-type')?.includes('application/json')) {
      const parsed = reuseVersionRequestSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success)
        throw new ValidationError(
          toIssues(parsed.error.issues),
        );
      return created(c, await service(c).reuseVersion(library, documentId, parsed.data));
    }
    const { file, data } = await upload(c, newVersionRequestSchema);
    return created(c, await service(c).addVersion(library, documentId, data, file));
  });
  app.get(
    `${DOCUMENT}/versions/:versionId/content`,
    validate('param', versionParam),
    validate('query', contentQuery),
    async (c) => {
      const { documentId, versionId } = c.req.valid('param');
      const download = c.req.valid('query').download === 'true';
      const { file, name } = await service(c).open(await at(c), documentId, versionId, download);
      const headers: Record<string, string> = {
        'Content-Type': file.row.contentType,
        'Content-Disposition': disposition(download ? 'attachment' : 'inline', name),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': FILE_CATEGORIES.document_file.cacheControl,
        ETag: file.etag,
      };
      if (!download && c.req.header('if-none-match') === file.etag) {
        void file.body.cancel();
        return c.body(null, 304, headers);
      }
      return c.body(file.body, 200, {
        ...headers,
        'Content-Length': String(file.row.sizeBytes),
      });
    },
  );
  app.put(`${DOCUMENT}/follow`, validate('param', documentParam), async (c) => {
    await service(c).follow(await at(c), c.req.valid('param').documentId, true);
    return c.body(null, 204);
  });
  app.delete(`${DOCUMENT}/follow`, validate('param', documentParam), async (c) => {
    await service(c).follow(await at(c), c.req.valid('param').documentId, false);
    return c.body(null, 204);
  });
  app.get(`${DOCUMENT}/downloads`, validate('param', documentParam), async (c) =>
    ok(c, {
      downloads: await service(c).downloads(await at(c), c.req.valid('param').documentId),
    }),
  );
  app.get(`${DOCUMENT}/access/options`, validate('param', documentParam), async (c) =>
    ok(c, await service(c).accessOptions(await at(c), c.req.valid('param').documentId)),
  );
  app.put(
    `${DOCUMENT}/access`,
    validate('param', documentParam),
    validate('json', documentAccessRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).setAccess(
          await at(c),
          c.req.valid('param').documentId,
          c.req.valid('json'),
        ),
      ),
  );
  return app;
}

/** `/api/v1/projects/{id}/documents` — PLT-43. */
export const projectDocumentRoutes = libraryRoutes(true);

/**
 * `/api/v1/documents` — the company library; before it the deleted documents of both libraries
 * (US-112), which need only `documents.restore`.
 */
export const documentRoutes = new Hono<AppEnv>()
  .get(
    '/deleted',
    signedIn,
    mayRestore,
    validate('query', deletedDocumentsQuerySchema),
    async (c) => ok(c, await service(c).deleted(tenantOf(c), c.req.valid('query'))),
  )
  .post('/:id/restore', signedIn, mayRestore, validate('param', idParam), async (c) =>
    ok(
      c,
      await service(c).restore(tenantOf(c), c.get('principal'), c.req.valid('param').id),
    ),
  )
  .route('/', libraryRoutes(false));

/** `/api/v1/document-settings/categories` — US-076 (O-311). */
export const documentSettingsRoutes = new Hono<AppEnv>()
  .get('/categories', signedIn, settings, async (c) =>
    ok(c, { categories: await service(c).categories.list(tenantOf(c).id) }),
  )
  .post(
    '/categories',
    signedIn,
    settings,
    validate('json', documentCategoryRequestSchema),
    async (c) =>
      created(
        c,
        await service(c).categories.create(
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
    validate('json', documentCategoryRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).categories.update(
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
      await service(c).categories.setStatus(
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
      await service(c).categories.setStatus(
        tenantOf(c),
        c.get('principal'),
        c.req.valid('param').id,
        'active',
      ),
    ),
  );
