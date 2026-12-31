import {
  generateId,
  NOTIFICATION_RETENTION_DAYS,
  type NotificationParams,
  type NotificationType,
  notificationCategory,
  typesOfCategories,
  type NotificationCategory,
} from '@hse/shared';
import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, type SQL, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import { HIDEABLE } from './notification-preferences';
import { notification, type NotificationRow } from './notification.schema';

/** PLT-17 FR-1. Written in the caller's `UnitOfWork`, one row per recipient (T-40). */
export interface NotificationEvent {
  type: NotificationType;
  companyId: string;
  projectId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  /** Never notified about their own change (T-41). `null` = the system. */
  actorUserId: string | null;
  params: NotificationParams;
  recipients: Iterable<string>;
}

/** Server-side guard: parameters are short names and codes, never documents. */
export const NOTIFICATION_PARAMS_MAX_BYTES = 2048;

const DAY_MS = 24 * 60 * 60 * 1000;

/** One parameter however many types: D1 allows 100 in a statement. */
function inTypes(types: readonly NotificationType[], not: boolean): SQL {
  const list = sql`(select value from json_each(${JSON.stringify(types)}))`;
  return not ? sql`${notification.type} not in ${list}` : sql`${notification.type} in ${list}`;
}

/** US-071: what the reader looks at. Times are instants; `to` is exclusive. */
export interface NotificationFilter {
  unread?: boolean;
  categories?: readonly NotificationCategory[];
  /** Switched off in the app: left out. */
  hidden: readonly NotificationCategory[];
  projectId?: string;
  from?: number;
  to?: number;
}

export interface NotificationCursor {
  createdAt: number;
  id: string;
}

export function parseCursor(value: string | undefined): NotificationCursor | null {
  if (!value) return null;
  const [createdAt, id] = value.split('_');
  return createdAt && id ? { createdAt: Number(createdAt), id } : null;
}

export function cursorOf(row: { createdAt: Date; id: string }): string {
  return `${String(row.createdAt.getTime())}_${row.id}`;
}

/**
 * The one notification service for every module (Master Rules §6, PLT-17). Reads are always
 * scoped to one recipient in one company (FR-11).
 */
export class NotificationService {
  constructor(
    private readonly db: Database,
    private readonly clock: () => number = Date.now,
  ) {}

  /** Was anyone told this about the record before? For notices sent only once. */
  async wasSent(type: NotificationType, entityId: string): Promise<boolean> {
    const row = await this.db
      .select({ id: notification.id })
      .from(notification)
      .where(and(eq(notification.type, type), eq(notification.entityId, entityId)))
      .limit(1)
      .get();
    return row !== undefined;
  }

  entries(event: NotificationEvent): Statement[] {
    const params = JSON.stringify(event.params);
    if (new TextEncoder().encode(params).length > NOTIFICATION_PARAMS_MAX_BYTES) {
      throw new Error(`Notification params too large for ${event.type}`);
    }
    const recipients = new Set(event.recipients);
    if (event.actorUserId) recipients.delete(event.actorUserId);
    const createdAt = new Date(this.clock());
    return [...recipients].map((recipientUserId) =>
      this.db.insert(notification).values({
        id: generateId(),
        companyId: event.companyId,
        recipientUserId,
        type: event.type,
        params,
        actorUserId: event.actorUserId,
        projectId: event.projectId ?? null,
        entityType: event.entityType ?? null,
        entityId: event.entityId ?? null,
        createdAt,
        readAt: this.readAtFor(event, recipientUserId, createdAt),
        emailState: 'waiting',
      }),
    );
  }

  /** PLT-48 FR-3: read from the start for somebody who has switched the category off. */
  private readAtFor(event: NotificationEvent, userId: string, createdAt: Date) {
    const category = notificationCategory(event.type);
    if (!HIDEABLE.has(category)) return null;
    return sql<Date>`case when coalesce(
      (select p.in_app from notification_preference p where p.user_id = ${userId} and p.category = ${category}),
      (select d.in_app from company_notification_default d where d.company_id = ${event.companyId} and d.category = ${category}),
      1) = 0 then ${createdAt.getTime()} end`;
  }

  /**
   * PLT-22 § Notifications: a recipient who already has an unread notification of the same type
   * about the same record from the last `windowMs` gets that one updated (`count` + 1, moved to
   * the top) instead of a new one.
   */
  async groupedEntries(event: NotificationEvent, windowMs: number): Promise<Statement[]> {
    const recipients = new Set(event.recipients);
    if (event.actorUserId) recipients.delete(event.actorUserId);
    if (recipients.size === 0 || !event.entityId) return [];
    const now = this.clock();
    const existing = await this.db
      .select()
      .from(notification)
      .where(
        and(
          eq(notification.companyId, event.companyId),
          eq(notification.type, event.type),
          eq(notification.entityId, event.entityId),
          inArray(notification.recipientUserId, [...recipients]),
          // Unread, or never shown because the category is off.
          or(isNull(notification.readAt), eq(notification.readAt, notification.createdAt)),
          gt(notification.createdAt, new Date(now - windowMs)),
        ),
      )
      .all();
    const statements: Statement[] = [];
    for (const row of existing) {
      if (!recipients.delete(row.recipientUserId)) continue;
      const previous = JSON.parse(row.params) as NotificationParams;
      const params = { ...event.params, count: (previous.count ?? 1) + 1 };
      statements.push(
        this.db
          .update(notification)
          .set({
            params: JSON.stringify(params),
            actorUserId: event.actorUserId,
            createdAt: new Date(now),
            readAt: row.readAt ? new Date(now) : null,
            // Something new to tell, also when the first message went out already.
            emailState: row.emailState === 'for_summary' ? 'for_summary' : 'waiting',
          })
          .where(eq(notification.id, row.id)),
      );
    }
    statements.push(...this.entries({ ...event, recipients }));
    return statements;
  }

  /** The reader's own notifications, within a filter (US-071). */
  private matching(userId: string, companyId: string, filter: NotificationFilter): SQL | undefined {
    const conditions: (SQL | undefined)[] = [
      eq(notification.recipientUserId, userId),
      eq(notification.companyId, companyId),
      filter.unread ? isNull(notification.readAt) : undefined,
      filter.projectId ? eq(notification.projectId, filter.projectId) : undefined,
      filter.from === undefined ? undefined : gte(notification.createdAt, new Date(filter.from)),
      filter.to === undefined ? undefined : lt(notification.createdAt, new Date(filter.to)),
    ];
    if (filter.categories?.length)
      conditions.push(inTypes(typesOfCategories(filter.categories), false));
    if (filter.hidden.length > 0) conditions.push(inTypes(typesOfCategories(filter.hidden), true));
    return and(...conditions);
  }

  /** FR-5. The unread ones that aren't switched off. */
  async unreadCount(
    userId: string,
    companyId: string,
    hidden: readonly NotificationCategory[] = [],
  ): Promise<number> {
    const row = await this.db
      .select({ value: sql<number>`count(*)` })
      .from(notification)
      .where(this.matching(userId, companyId, { unread: true, hidden }))
      .get();
    return row?.value ?? 0;
  }

  /** FR-6: newest first; one extra row is read to know whether there is a next page. */
  async list(
    userId: string,
    companyId: string,
    query: NotificationFilter & { before: NotificationCursor | null; limit: number },
  ): Promise<{ rows: NotificationRow[]; next: string | null }> {
    const conditions = [this.matching(userId, companyId, query)];
    if (query.before) {
      const at = new Date(query.before.createdAt);
      const older = or(
        lt(notification.createdAt, at),
        and(eq(notification.createdAt, at), lt(notification.id, query.before.id)),
      );
      if (older) conditions.push(older);
    }
    const rows = await this.db
      .select()
      .from(notification)
      .where(and(...conditions))
      .orderBy(desc(notification.createdAt), desc(notification.id))
      .limit(query.limit + 1)
      .all();
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return { rows: page, next: rows.length > query.limit && last ? cursorOf(last) : null };
  }

  /** US-071 FR-4: up to three unread urgent ones of the last day first, then the newest. */
  async bell(
    userId: string,
    companyId: string,
    hidden: readonly NotificationCategory[],
    limit: number,
  ): Promise<NotificationRow[]> {
    const urgent = await this.db
      .select()
      .from(notification)
      .where(
        this.matching(userId, companyId, {
          unread: true,
          categories: ['urgent'],
          hidden,
          from: this.clock() - DAY_MS,
        }),
      )
      .orderBy(desc(notification.createdAt), desc(notification.id))
      .limit(3)
      .all();
    const { rows } = await this.list(userId, companyId, { hidden, before: null, limit });
    const first = new Set(urgent.map((row) => row.id));
    return [...urgent, ...rows.filter((row) => !first.has(row.id))].slice(0, limit);
  }

  /** The projects named in the reader's own notifications (US-071 FR-2). */
  async projectIds(userId: string, companyId: string): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ projectId: notification.projectId })
      .from(notification)
      .where(
        and(
          eq(notification.recipientUserId, userId),
          eq(notification.companyId, companyId),
          isNotNull(notification.projectId),
        ),
      )
      .all();
    return rows.flatMap((row) => (row.projectId ? [row.projectId] : []));
  }

  find(userId: string, companyId: string, id: string): Promise<NotificationRow | undefined> {
    return this.db
      .select()
      .from(notification)
      .where(
        and(
          eq(notification.id, id),
          eq(notification.recipientUserId, userId),
          eq(notification.companyId, companyId),
        ),
      )
      .get();
  }

  /** FR-7: idempotent; only the reader's own. */
  async markRead(userId: string, companyId: string, id: string): Promise<void> {
    await this.db
      .update(notification)
      .set({ readAt: new Date(this.clock()) })
      .where(
        and(
          eq(notification.id, id),
          eq(notification.recipientUserId, userId),
          eq(notification.companyId, companyId),
          isNull(notification.readAt),
        ),
      )
      .run();
  }

  /** US-073 FR-3: has this person been told about this record since then? */
  async wasTold(
    userId: string,
    type: NotificationType,
    entityId: string,
    since: number,
  ): Promise<boolean> {
    const row = await this.db
      .select({ id: notification.id })
      .from(notification)
      .where(
        and(
          eq(notification.recipientUserId, userId),
          eq(notification.type, type),
          eq(notification.entityId, entityId),
          gte(notification.createdAt, new Date(since)),
        ),
      )
      .get();
    return row !== undefined;
  }

  /** US-071 FR-3: to come back to it later. The reader has seen it, so no email follows. */
  async markUnread(userId: string, companyId: string, id: string): Promise<void> {
    await this.db
      .update(notification)
      .set({
        readAt: null,
        emailState: sql`case when ${notification.emailState} = 'sent' then 'sent' else 'skipped' end`,
      })
      .where(
        and(
          eq(notification.id, id),
          eq(notification.recipientUserId, userId),
          eq(notification.companyId, companyId),
          isNotNull(notification.readAt),
        ),
      )
      .run();
  }

  /** A record's notifications, when its reader sees the news on the page itself. */
  async markEntityRead(
    userId: string,
    companyId: string,
    entity: { type: string; id: string },
  ): Promise<void> {
    await this.db
      .update(notification)
      .set({ readAt: new Date(this.clock()) })
      .where(
        and(
          eq(notification.recipientUserId, userId),
          eq(notification.companyId, companyId),
          eq(notification.entityType, entity.type),
          eq(notification.entityId, entity.id),
          isNull(notification.readAt),
        ),
      )
      .run();
  }

  /** US-071 FR-5: within the filter the reader looks at. Returns how many. */
  async markAllRead(
    userId: string,
    companyId: string,
    filter: NotificationFilter,
  ): Promise<number> {
    const result = await this.db
      .update(notification)
      .set({ readAt: new Date(this.clock()) })
      .where(this.matching(userId, companyId, { ...filter, unread: true }))
      .run();
    return result.meta.changes;
  }

  /** FR-9 (O-63): removes notifications older than one year, 500 at a time. */
  async purgeExpired(): Promise<number> {
    const cutoff = new Date(this.clock() - NOTIFICATION_RETENTION_DAYS * DAY_MS);
    let removed = 0;
    for (;;) {
      const ids = (
        await this.db
          .select({ id: notification.id })
          .from(notification)
          .where(lt(notification.createdAt, cutoff))
          .limit(500)
          .all()
      ).map((row) => row.id);
      if (ids.length === 0) return removed;
      await this.db.delete(notification).where(inArray(notification.id, ids)).run();
      removed += ids.length;
    }
  }
}
