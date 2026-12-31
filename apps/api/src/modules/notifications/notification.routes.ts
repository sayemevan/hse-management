import {
  nextIsoDate,
  type NotificationDto,
  notificationListQuerySchema,
  type NotificationPageDto,
  type NotificationParams,
  type NotificationProjectDto,
  notificationReadAllSchema,
  zonedDayStart,
} from '@hse/shared';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import { NotFoundError, ValidationError } from '../../core/errors/app-error';
import { ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase, type Database } from '../../database/client';
import {
  type NotificationFilter,
  NotificationPreferences,
  type NotificationRow,
  NotificationService,
  parseCursor,
} from '../../platform/notification';
import { permissionResolverFor, userNames, validateIdentitySession } from '../identity';
import { ProjectDirectory } from '../project';
import { NotificationAccess } from './notification-access';

const signedIn = authenticate(validateIdentitySession);
const idParam = z.object({ id: z.uuid() });
/** The bell's panel (PLT-17). */
const BELL_ROWS = 10;

export function companyOf(c: Context<AppEnv>) {
  const tenant = c.get('tenant');
  if (tenant.kind !== 'company') throw new NotFoundError();
  return tenant.company;
}

function setup(c: Context<AppEnv>) {
  const db = createDatabase(c.env.DB);
  const company = companyOf(c);
  const { userId } = c.get('principal');
  return {
    db,
    company,
    userId,
    notifications: new NotificationService(db),
    hidden: () => new NotificationPreferences(db).hidden(userId, company.id),
  };
}

async function toItems(db: Database, rows: NotificationRow[]): Promise<NotificationDto[]> {
  const names = await userNames(
    db,
    rows.flatMap((row) => (row.actorUserId ? [row.actorUserId] : [])),
  );
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    params: JSON.parse(row.params) as NotificationParams,
    actorName: row.actorUserId ? (names.get(row.actorUserId) ?? null) : null,
    projectId: row.projectId,
    createdAt: row.createdAt.getTime(),
    readAt: row.readAt?.getTime() ?? null,
  }));
}

/** US-071: the days are whole days in the company's time zone. */
const period = (query: { from?: string; to?: string }, timeZone: string) => ({
  ...(query.from ? { from: zonedDayStart(query.from, timeZone) } : {}),
  ...(query.to ? { to: zonedDayStart(nextIsoDate(query.to), timeZone) } : {}),
});

/** `/api/v1/notifications` — PLT-17, US-071. Only the signed-in user's own notifications. */
export const notificationRoutes = new Hono<AppEnv>()
  .get('/', signedIn, validate('query', notificationListQuerySchema), async (c) => {
    const { db, company, userId, notifications, hidden } = setup(c);
    const query = c.req.valid('query');
    const filter: NotificationFilter = {
      unread: query.unread,
      categories: query.category,
      hidden: query.hidden ? [] : await hidden(),
      projectId: query.project,
      ...period(query, company.timeZone),
    };
    const { rows, next } = await notifications.list(userId, company.id, {
      ...filter,
      before: parseCursor(query.before),
      limit: query.limit,
    });
    const body: NotificationPageDto = { nextBefore: next, items: await toItems(db, rows) };
    return ok(c, body);
  })
  .get('/bell', signedIn, async (c) => {
    const { db, company, userId, notifications, hidden } = setup(c);
    const rows = await notifications.bell(userId, company.id, await hidden(), BELL_ROWS);
    return ok(c, { items: await toItems(db, rows) });
  })
  .get('/unread-count', signedIn, async (c) => {
    const { company, userId, notifications, hidden } = setup(c);
    return ok(c, { count: await notifications.unreadCount(userId, company.id, await hidden()) });
  })
  // US-071 FR-2: only projects in the reader's own notifications, also one they lost since.
  .get('/projects', signedIn, async (c) => {
    const { db, company, userId, notifications } = setup(c);
    const found = await new ProjectDirectory(db).getMany(
      company.id,
      await notifications.projectIds(userId, company.id),
    );
    const projects: NotificationProjectDto[] = [...found.values()]
      .map(({ id, code, name }) => ({ id, code, name }))
      .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
    return ok(c, projects);
  })
  .post('/read-all', signedIn, async (c) => {
    const { company, userId, notifications, hidden } = setup(c);
    // An app from before Sprint 19 sends no body: everything.
    const parsed = notificationReadAllSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success)
      throw new ValidationError(
        parsed.error.issues.map(({ path, message }) => ({ path: path.join('.'), message })),
      );
    const { category, project, hidden: alsoHidden, ...days } = parsed.data;
    const marked = await notifications.markAllRead(userId, company.id, {
      categories: category,
      projectId: project,
      hidden: alsoHidden ? [] : await hidden(),
      ...period(days, company.timeZone),
    });
    return ok(c, { marked });
  })
  .post('/:id/read', signedIn, validate('param', idParam), async (c) => {
    const { company, userId, notifications } = setup(c);
    const { id } = c.req.valid('param');
    if (!(await notifications.find(userId, company.id, id))) throw new NotFoundError();
    await notifications.markRead(userId, company.id, id);
    return c.body(null, 204);
  })
  // US-071 FR-3
  .post('/:id/unread', signedIn, validate('param', idParam), async (c) => {
    const { company, userId, notifications } = setup(c);
    const { id } = c.req.valid('param');
    if (!(await notifications.find(userId, company.id, id))) throw new NotFoundError();
    await notifications.markUnread(userId, company.id, id);
    return c.body(null, 204);
  })
  .get('/:id/open', signedIn, validate('param', idParam), async (c) => {
    const { db, company, userId, notifications } = setup(c);
    const row = await notifications.find(userId, company.id, c.req.valid('param').id);
    if (!row) throw new NotFoundError();
    await notifications.markRead(userId, company.id, row.id);
    return ok(
      c,
      await new NotificationAccess(
        db,
        permissionResolverFor(c),
        c.get('principal'),
        company,
      ).target(row),
    );
  });
