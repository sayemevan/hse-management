import { and, desc, eq, gte, isNull, lt, not, or, type SQL, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import { auditCursorOf, olderThan } from './audit-cursor';
import { auditLog } from './audit-log.schema';

export type AuditRow = typeof auditLog.$inferSelect;

export interface AuditScope {
  /** One company, or the platform's page over all of them (T-182: never neither). */
  companyId: string | null;
  /** Company page: actions of groups the reader has no right to. */
  withoutActions?: readonly string[];
  /** Platform page: the only actions of companies it shows (O-369), as an SQL condition. */
  onlyActionsOfCompanies?: readonly string[];
}

export interface AuditFilter {
  from: number;
  /** Exclusive. */
  until: number;
  actorUserId?: string | undefined;
  actions?: readonly string[] | undefined;
  projectId?: string | undefined;
  /** Platform page only. */
  companyId?: string | undefined;
  outcome?: 'success' | 'failure' | undefined;
  entity?: { type: string; id: string } | undefined;
  before?: string | undefined;
  limit: number;
}

const inActions = (actions: readonly string[]): SQL =>
  sql`${auditLog.action} in (select value from json_each(${JSON.stringify(actions)}))`;

function scopeCondition(scope: AuditScope): SQL | undefined {
  if (scope.companyId !== null) {
    return and(
      eq(auditLog.companyId, scope.companyId),
      scope.withoutActions?.length ? not(inActions(scope.withoutActions)) : undefined,
    );
  }
  return or(isNull(auditLog.companyId), inActions(scope.onlyActionsOfCompanies ?? []));
}

/** PLT-47: reading the audit log. There is no way to write or change anything here. */
export class AuditLogReader {
  constructor(private readonly db: Database) {}

  async page(scope: AuditScope, filter: AuditFilter) {
    const rows = await this.db
      .select()
      .from(auditLog)
      .where(
        and(
          scopeCondition(scope),
          gte(auditLog.occurredAt, new Date(filter.from)),
          lt(auditLog.occurredAt, new Date(filter.until)),
          filter.actorUserId ? eq(auditLog.actorUserId, filter.actorUserId) : undefined,
          filter.actions ? inActions(filter.actions) : undefined,
          filter.projectId ? eq(auditLog.projectId, filter.projectId) : undefined,
          filter.companyId ? eq(auditLog.companyId, filter.companyId) : undefined,
          filter.outcome ? eq(auditLog.outcome, filter.outcome) : undefined,
          filter.entity
            ? and(
                eq(auditLog.entityType, filter.entity.type),
                eq(auditLog.entityId, filter.entity.id),
              )
            : undefined,
          olderThan(filter.before),
        ),
      )
      .orderBy(desc(auditLog.occurredAt), desc(auditLog.id))
      .limit(filter.limit + 1)
      .all();
    const items = rows.slice(0, filter.limit);
    const last = items.at(-1);
    return { items, nextBefore: rows.length > filter.limit && last ? auditCursorOf(last) : null };
  }

  find(scope: AuditScope, id: string): Promise<AuditRow | undefined> {
    return this.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.id, id), scopeCondition(scope)))
      .get();
  }

  /** PLT-47 FR-10: whether this person already has an entry of this action since then. */
  async hasEntrySince(
    companyId: string | null,
    actorUserId: string,
    action: string,
    since: number,
  ): Promise<boolean> {
    const row = await this.db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          companyId === null ? isNull(auditLog.companyId) : eq(auditLog.companyId, companyId),
          eq(auditLog.actorUserId, actorUserId),
          gte(auditLog.occurredAt, new Date(since)),
          eq(auditLog.action, action),
        ),
      )
      .limit(1)
      .get();
    return row !== undefined;
  }
}
