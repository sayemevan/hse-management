import { and, eq } from 'drizzle-orm';

import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import { seedMark } from './seed-mark.schema';

export class SeedMarks {
  constructor(private readonly db: Database) {}

  async done(companyId: string, key: string): Promise<boolean> {
    const row = await this.db
      .select({ key: seedMark.key })
      .from(seedMark)
      .where(and(eq(seedMark.companyId, companyId), eq(seedMark.key, key)))
      .get();
    return row !== undefined;
  }

  /** Part of the batch that adds the data; the primary key fails the slower of two requests. */
  mark(companyId: string, key: string, now: Date, skipped: readonly string[] = []): Statement {
    return this.db.insert(seedMark).values({ companyId, key, skipped: [...skipped], createdAt: now });
  }
}

/** Another first request won: its batch added the same data. */
export function isSeedRace(error: unknown): boolean {
  return String((error as { message?: unknown } | null)?.message ?? error).includes('UNIQUE');
}
