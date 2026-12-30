import {
  addAttendeesRequestSchema,
  createToolboxTalkRequestSchema,
  markAttendeesRequestSchema,
  myToolboxTalksQuerySchema,
  TOOLBOX_TALK_FILE_KINDS,
  TOOLBOX_TALK_LIMITS,
  timelineQuerySchema,
  toolboxTalkActionRequestSchema,
  toolboxTalkAddendumRequestSchema,
  toolboxTalkListQuerySchema,
  toolboxTalkRiskAssessmentsRequestSchema,
  toolboxTalkTopicListQuerySchema,
  toolboxTalkTopicRequestSchema,
  toolboxTalkTransitionRequestSchema,
  type ToolboxTalkFileKind,
  unableToSignRequestSchema,
  updateAttendeeRequestSchema,
  updateToolboxTalkRequestSchema,
  updateToolboxTalkTopicRequestSchema,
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
import { createDatabase } from '../../database/client';
import { FILE_CATEGORIES, type FileCategory, type OpenedFile } from '../../platform/file-storage';
import { permissionResolverFor, requireCompanyPermission, validateIdentitySession } from '../identity';
import { currentProject, requireProjectPermission } from '../project';
import { ToolboxTalkContext } from './toolbox-talk-context';
import { ToolboxTalkService } from './toolbox-talk.service';

const signedIn = authenticate(validateIdentitySession);
const onProject = requireProjectPermission('projects.view');
const settings = requireCompanyPermission('toolbox_talks.settings.manage');
const idParam = z.object({ id: z.uuid() });
const talkParam = z.object({ id: z.uuid(), talkId: z.uuid() });
const attendeeParam = talkParam.extend({ attendeeId: z.uuid() });
const signatureParam = talkParam.extend({ signatureId: z.uuid() });
const fileParam = talkParam.extend({ fileId: z.uuid() });
const historyQuery = timelineQuerySchema.pick({ before: true });
const searchQuery = z.object({ search: z.string().trim().max(100).optional() });
const workforceQuery = z.object({
  search: z.string().trim().max(100).optional(),
  date: z.iso.date(),
});

function tenantOf(c: Context<AppEnv>): TenantCompany {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

function service(c: Context<AppEnv>): ToolboxTalkService {
  return new ToolboxTalkService(
    new ToolboxTalkContext({
      db: createDatabase(c.env.DB),
      meta: requestMeta(c),
      clock: Date.now,
      bucket: c.env.FILES,
      resolver: permissionResolverFor(c),
    }),
  );
}

function serve(c: Context<AppEnv>, opened: OpenedFile | null, category: FileCategory): Response {
  if (!opened) throw new NotFoundError();
  const download = c.req.query('download') === 'true';
  const headers: Record<string, string> = {
    'Content-Type': opened.row.contentType,
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${opened.row.fileName}"`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': FILE_CATEGORIES[category].cacheControl,
    ETag: opened.etag,
  };
  if (c.req.header('if-none-match') === opened.etag) {
    void opened.body.cancel();
    return c.body(null, 304, headers);
  }
  return c.body(opened.body, 200, { ...headers, 'Content-Length': String(opened.row.sizeBytes) });
}

async function uploadOf(c: Context<AppEnv>): Promise<{ file: File; form: FormData }> {
  const form = await c.req.formData().catch(() => null);
  const upload = form?.get('file');
  if (!form || !(upload instanceof File)) throw new ValidationError([{ path: 'file', message: 'required' }]);
  return { file: upload, form };
}

function textField(form: FormData, name: string, max: number): string | null {
  const value = form.get(name);
  return typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, max) : null;
}

/** `/api/v1/toolbox-talk-settings` — the topic library (US-086, O-234). */
export const toolboxTalkSettingsRoutes = new Hono<AppEnv>()
  .get('/topics', signedIn, settings, validate('query', toolboxTalkTopicListQuerySchema), async (c) =>
    ok(c, await service(c).topics.list(tenantOf(c), c.req.valid('query'))),
  )
  .post('/topics', signedIn, settings, validate('json', toolboxTalkTopicRequestSchema), async (c) =>
    created(c, await service(c).topics.create(tenantOf(c), c.get('principal'), c.req.valid('json'))),
  )
  .get('/topics/:id', signedIn, settings, validate('param', idParam), async (c) =>
    ok(c, await service(c).topics.detail(tenantOf(c), c.req.valid('param').id)),
  )
  .patch(
    '/topics/:id',
    signedIn,
    settings,
    validate('param', idParam),
    validate('json', updateToolboxTalkTopicRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).topics.update(tenantOf(c), c.get('principal'), c.req.valid('param').id, c.req.valid('json')),
      ),
  )
  .post('/topics/:id/retire', signedIn, settings, validate('param', idParam), async (c) =>
    ok(c, await service(c).topics.setStatus(tenantOf(c), c.get('principal'), c.req.valid('param').id, 'retired')),
  )
  .post('/topics/:id/reactivate', signedIn, settings, validate('param', idParam), async (c) =>
    ok(c, await service(c).topics.setStatus(tenantOf(c), c.get('principal'), c.req.valid('param').id, 'active')),
  )
  .post('/topics/:id/file', signedIn, settings, validate('param', idParam), async (c) => {
    const { file } = await uploadOf(c);
    return ok(c, await service(c).topics.setFile(tenantOf(c), c.get('principal'), c.req.valid('param').id, file));
  });

const P = '/:id/toolbox-talks/:talkId';

async function assertConductOrManage(c: Context<AppEnv>): Promise<void> {
  const granted = await permissionResolverFor(c).projectPermissions(
    c.get('principal').userId,
    tenantOf(c).id,
    currentProject(c).id,
  );
  if (!granted.has('projects.toolbox_talks.conduct') && !granted.has('projects.toolbox_talks.manage'))
    throw new ForbiddenError();
}

/** `/api/v1/projects/{id}/toolbox-talks` — PLT-37, US-086 – US-090. */
export const projectToolboxTalkRoutes = new Hono<AppEnv>()
  .get('/:id/toolbox-talk-topics', signedIn, onProject, validate('query', searchQuery), async (c) => {
    await assertConductOrManage(c);
    return ok(c, await service(c).topics.list(tenantOf(c), { search: c.req.valid('query').search, activeOnly: true }));
  })
  .get('/:id/toolbox-talk-topics/:topicId/file', signedIn, onProject, async (c) => {
    const topicId = z.uuid().safeParse(c.req.param('topicId'));
    if (!topicId.success) throw new NotFoundError();
    return serve(c, await service(c).topics.openFile(tenantOf(c), topicId.data), 'toolbox_talk_topic_file');
  })
  .get('/:id/toolbox-talk-risk-assessments', signedIn, onProject, validate('query', searchQuery), async (c) =>
    ok(
      c,
      await service(c).riskAssessmentOptions(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('query').search),
    ),
  )
  .get('/:id/toolbox-talk-workforce', signedIn, onProject, validate('query', workforceQuery), async (c) => {
    const { search, date } = c.req.valid('query');
    return ok(c, await service(c).workforceOptions(tenantOf(c), currentProject(c), c.get('principal'), search ?? '', date));
  })
  .get('/:id/toolbox-talks', signedIn, onProject, validate('query', toolboxTalkListQuerySchema), async (c) =>
    ok(c, await service(c).list(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('query'))),
  )
  .post('/:id/toolbox-talks', signedIn, onProject, validate('json', createToolboxTalkRequestSchema), async (c) =>
    created(c, await service(c).create(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('json'))),
  )
  .get(P, signedIn, onProject, validate('param', talkParam), async (c) =>
    ok(c, await service(c).detail(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').talkId)),
  )
  .patch(P, signedIn, onProject, validate('param', talkParam), validate('json', updateToolboxTalkRequestSchema), async (c) =>
    ok(
      c,
      await service(c).update(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').talkId, c.req.valid('json')),
    ),
  )
  .put(
    `${P}/risk-assessments`,
    signedIn,
    onProject,
    validate('param', talkParam),
    validate('json', toolboxTalkRiskAssessmentsRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).setRiskAssessments(
          tenantOf(c),
          currentProject(c),
          c.get('principal'),
          c.req.valid('param').talkId,
          c.req.valid('json').revisionIds,
        ),
      ),
  )
  .post(`${P}/attendees`, signedIn, onProject, validate('param', talkParam), validate('json', addAttendeesRequestSchema), async (c) =>
    ok(
      c,
      await service(c).addAttendees(
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        c.req.valid('param').talkId,
        c.req.valid('json'),
      ),
    ),
  )
  .post(
    `${P}/attendees/mark`,
    signedIn,
    onProject,
    validate('param', talkParam),
    validate('json', markAttendeesRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).markExpected(
          tenantOf(c),
          currentProject(c),
          c.get('principal'),
          c.req.valid('param').talkId,
          c.req.valid('json').markExpected,
        ),
      ),
  )
  .patch(
    `${P}/attendees/:attendeeId`,
    signedIn,
    onProject,
    validate('param', attendeeParam),
    validate('json', updateAttendeeRequestSchema),
    async (c) => {
      const { talkId, attendeeId } = c.req.valid('param');
      return ok(
        c,
        await service(c).updateAttendee(tenantOf(c), currentProject(c), c.get('principal'), talkId, attendeeId, c.req.valid('json')),
      );
    },
  )
  .delete(`${P}/attendees/:attendeeId`, signedIn, onProject, validate('param', attendeeParam), async (c) => {
    const { talkId, attendeeId } = c.req.valid('param');
    return ok(c, await service(c).removeAttendee(tenantOf(c), currentProject(c), c.get('principal'), talkId, attendeeId));
  })
  // US-089: a drawn signature (multipart: file, attendeeId or role=conductor).
  .post(`${P}/signatures`, signedIn, onProject, validate('param', talkParam), async (c) => {
    const { file, form } = await uploadOf(c);
    const role = form.get('role') === 'conductor' ? 'conductor' : 'attendee';
    const attendeeId = textField(form, 'attendeeId', 64);
    if (role === 'attendee' && !attendeeId) throw new ValidationError([{ path: 'attendeeId', message: 'required' }]);
    return ok(
      c,
      await service(c).addSignature(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').talkId, {
        role,
        attendeeId,
        method: 'drawn',
        image: file,
        reason: null,
        userAgent: c.req.header('user-agent') ?? null,
      }),
    );
  })
  .post(
    `${P}/signatures/unable`,
    signedIn,
    onProject,
    validate('param', talkParam),
    validate('json', unableToSignRequestSchema),
    async (c) => {
      const body = c.req.valid('json');
      return ok(
        c,
        await service(c).addSignature(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').talkId, {
          role: 'attendee',
          attendeeId: body.attendeeId,
          method: 'unable',
          image: null,
          reason: body.reason,
          userAgent: c.req.header('user-agent') ?? null,
        }),
      );
    },
  )
  .post(`${P}/signatures/conductor-confirm`, signedIn, onProject, validate('param', talkParam), async (c) =>
    ok(
      c,
      await service(c).addSignature(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').talkId, {
        role: 'conductor',
        attendeeId: null,
        method: 'confirmed',
        image: null,
        reason: null,
        userAgent: c.req.header('user-agent') ?? null,
      }),
    ),
  )
  .delete(`${P}/signatures/:signatureId`, signedIn, onProject, validate('param', signatureParam), async (c) => {
    const { talkId, signatureId } = c.req.valid('param');
    return ok(c, await service(c).clearSignature(tenantOf(c), currentProject(c), c.get('principal'), talkId, signatureId));
  })
  .get(`${P}/signatures/:signatureId/image`, signedIn, onProject, validate('param', signatureParam), async (c) => {
    const { talkId, signatureId } = c.req.valid('param');
    return serve(
      c,
      await service(c).openSignatureImage(tenantOf(c), currentProject(c), c.get('principal'), talkId, signatureId),
      'toolbox_talk_signature',
    );
  })
  .post(`${P}/confirm`, signedIn, onProject, validate('param', talkParam), async (c) =>
    ok(
      c,
      await service(c).confirm(
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        c.req.valid('param').talkId,
        c.req.header('user-agent') ?? null,
      ),
    ),
  )
  .post(`${P}/files`, signedIn, onProject, validate('param', talkParam), async (c) => {
    const { file, form } = await uploadOf(c);
    const kindValue = form.get('kind');
    const kind: ToolboxTalkFileKind = TOOLBOX_TALK_FILE_KINDS.includes(kindValue as ToolboxTalkFileKind)
      ? (kindValue as ToolboxTalkFileKind)
      : 'photo';
    return created(
      c,
      await service(c).addFile(
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        c.req.valid('param').talkId,
        file,
        kind,
        textField(form, 'caption', TOOLBOX_TALK_LIMITS.captionMax),
      ),
    );
  })
  .get(`${P}/files/:fileId`, signedIn, onProject, validate('param', fileParam), async (c) => {
    const { talkId, fileId } = c.req.valid('param');
    return serve(c, await service(c).openFile(tenantOf(c), currentProject(c), c.get('principal'), talkId, fileId), 'toolbox_talk_file');
  })
  .delete(`${P}/files/:fileId`, signedIn, onProject, validate('param', fileParam), async (c) => {
    const { talkId, fileId } = c.req.valid('param');
    return ok(c, await service(c).removeFile(tenantOf(c), currentProject(c), c.get('principal'), talkId, fileId));
  })
  .post(
    `${P}/transitions`,
    signedIn,
    onProject,
    validate('param', talkParam),
    validate('json', toolboxTalkTransitionRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).transition(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').talkId, c.req.valid('json')),
      ),
  )
  .post(
    `${P}/addenda`,
    signedIn,
    onProject,
    validate('param', talkParam),
    validate('json', toolboxTalkAddendumRequestSchema),
    async (c) =>
      ok(
        c,
        await service(c).addAddendum(
          tenantOf(c),
          currentProject(c),
          c.get('principal'),
          c.req.valid('param').talkId,
          c.req.valid('json').text,
        ),
      ),
  )
  .post(
    `${P}/actions`,
    signedIn,
    onProject,
    validate('param', talkParam),
    validate('json', toolboxTalkActionRequestSchema),
    async (c) =>
      created(
        c,
        await service(c).raiseAction(tenantOf(c), currentProject(c), c.get('principal'), c.req.valid('param').talkId, c.req.valid('json')),
      ),
  )
  .get(`${P}/history`, signedIn, onProject, validate('param', talkParam), validate('query', historyQuery), async (c) =>
    ok(
      c,
      await service(c).history(
        tenantOf(c),
        currentProject(c),
        c.get('principal'),
        c.req.valid('param').talkId,
        c.req.valid('query').before,
      ),
    ),
  );

/** `/api/v1/me/toolbox-talks` (PLT-37). */
export const toolboxTalkMeRoutes = new Hono<AppEnv>().get(
  '/toolbox-talks',
  signedIn,
  validate('query', myToolboxTalksQuerySchema),
  async (c) => ok(c, await service(c).mine(tenantOf(c), c.get('principal'), c.req.valid('query').tab)),
);
