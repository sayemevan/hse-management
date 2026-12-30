import { and, eq, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import { companyCounter } from './company-counter.schema';

/** Record numbers per company (T-157). Use like `RecordNumbers` (T-60): `peek`, then `claim`. */
export class CompanyNumbers {
  constructor(private readonly db: Database) {}

  async peek(companyId: string, kind: string): Promise<number> {
    const row = await this.db
      .select({ next: companyCounter.nextValue })
      .from(companyCounter)
      .where(and(eq(companyCounter.companyId, companyId), eq(companyCounter.kind, kind)))
      .get();
    return row?.next ?? 1;
  }

  /** Moves the counter past `number` (never backwards). */
  claim(companyId: string, kind: string, number: number): Statement {
    return this.db
      .insert(companyCounter)
      .values({ companyId, kind, nextValue: number + 1 })
      .onConflictDoUpdate({
        target: [companyCounter.companyId, companyCounter.kind],
        set: { nextValue: sql`max(${companyCounter.nextValue}, excluded.next_value)` },
      });
  }
}
