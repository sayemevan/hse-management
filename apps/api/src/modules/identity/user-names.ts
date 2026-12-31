import { and, eq, isNull, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import { inJson } from '../../platform/search';
import { user } from './identity.schema';
import { UserRepository } from './user.repository';

/** Display names by user id, for showing who changed a record (US-018 "archived by"). */
export function userNames(db: Database, ids: readonly string[]): Promise<Map<string, string>> {
  return new UserRepository(db).namesByIds(ids);
}

export interface UserSummary {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  status: string;
  companyId: string | null;
  /** Archived or removed: shown as "(former user)" (PLT-18 FR-9). */
  former: boolean;
}

/** Name, contact and status by user id (members list, timeline). */
export async function userSummaries(
  db: Database,
  ids: readonly string[],
): Promise<Map<string, UserSummary>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({
      id: user.id,
      fullName: user.fullName,
      email: sql<string>`coalesce(${user.archivedEmail}, ${user.email})`,
      phone: user.phone,
      status: user.status,
      companyId: user.companyId,
      deletedAt: user.deletedAt,
    })
    .from(user)
    .where(inJson(user.id, unique))
    .all();
  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        fullName: row.fullName,
        email: row.email,
        phone: row.phone,
        status: row.status,
        companyId: row.companyId,
        former: row.status === 'archived' || row.deletedAt !== null,
      },
    ]),
  );
}

/** Whom an email goes to, in which language (US-072). Undefined unless the account is active. */
export async function activeContact(db: Database, userId: string) {
  return db
    .select({
      id: user.id,
      companyId: user.companyId,
      email: user.email,
      preferredLanguage: user.preferredLanguage,
    })
    .from(user)
    .where(and(eq(user.id, userId), eq(user.status, 'active'), isNull(user.deletedAt)))
    .get();
}

/** The name behind a filter; null for someone who isn't in this company, whatever id is sent. */
export async function companyUserName(
  db: Database,
  companyId: string,
  userId: string | undefined,
): Promise<string | null> {
  if (!userId) return null;
  const found = (await userSummaries(db, [userId])).get(userId);
  return found?.companyId === companyId ? found.fullName : null;
}
