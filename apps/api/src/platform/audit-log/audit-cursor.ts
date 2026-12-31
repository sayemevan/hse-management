import { and, eq, lt, or, type SQL } from 'drizzle-orm';

import { auditLog } from './audit-log.schema';

/** T-182: the last entry of a page as `<epoch ms>_<id>`; entries of the same millisecond too. */
export function auditCursorOf(row: { occurredAt: Date; id: string }): string {
  return `${String(row.occurredAt.getTime())}_${row.id}`;
}

/** The condition "older than the cursor"; undefined without a cursor or for a broken one. */
export function olderThan(cursor: string | undefined): SQL | undefined {
  const match = /^(\d{1,15})_([0-9a-zA-Z-]{1,64})$/.exec(cursor ?? '');
  if (!match?.[1] || !match[2]) return undefined;
  const at = new Date(Number(match[1]));
  return or(
    lt(auditLog.occurredAt, at),
    and(eq(auditLog.occurredAt, at), lt(auditLog.id, match[2])),
  );
}
