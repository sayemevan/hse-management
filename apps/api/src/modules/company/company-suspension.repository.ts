import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import {
  company,
  companySuspension,
  type CompanyStatus,
  type CompanySuspensionRow,
} from './company.schema';

/** US-117: the only code that suspends a company or lifts a suspension. */
export class CompanySuspensionRepository {
  constructor(private readonly db: Database) {}

  list(companyId: string): Promise<CompanySuspensionRow[]> {
    return this.db
      .select()
      .from(companySuspension)
      .where(eq(companySuspension.companyId, companyId))
      .orderBy(desc(companySuspension.suspendedAt))
      .all();
  }

  /** The unique index refuses a second open suspension, and with it the whole batch. */
  suspend(input: {
    id: string;
    companyId: string;
    reason: string;
    reasonSent: boolean;
    actorId: string;
    now: number;
  }): Statement[] {
    const at = new Date(input.now);
    return [
      this.db.insert(companySuspension).values({
        id: input.id,
        companyId: input.companyId,
        reason: input.reason,
        reasonSent: input.reasonSent,
        suspendedAt: at,
        suspendedBy: input.actorId,
      }),
      this.db
        .update(company)
        .set({ status: 'suspended', updatedAt: at, updatedBy: input.actorId })
        .where(
          and(eq(company.id, input.companyId), inArray(company.status, ['active', 'read_only'])),
        ),
      this.guardStatus(input.companyId, 'suspended'),
    ];
  }

  lift(input: {
    companyId: string;
    status: 'active' | 'read_only';
    note: string | null;
    actorId: string;
    now: number;
  }): Statement[] {
    const at = new Date(input.now);
    return [
      // T-58 pattern: fails the batch when somebody else lifted it a moment ago.
      this.guardStatus(input.companyId, 'suspended'),
      this.db
        .update(companySuspension)
        .set({ liftedAt: at, liftedBy: input.actorId, liftNote: input.note })
        .where(
          and(eq(companySuspension.companyId, input.companyId), isNull(companySuspension.liftedAt)),
        ),
      this.db
        .update(company)
        .set({ status: input.status, updatedAt: at, updatedBy: input.actorId })
        .where(and(eq(company.id, input.companyId), eq(company.status, 'suspended'))),
    ];
  }

  private guardStatus(companyId: string, status: CompanyStatus): Statement {
    return this.db
      .select({
        ok: sql<number>`case when ${company.status} = ${status} then 1 else json('company status changed') end`,
      })
      .from(company)
      .where(eq(company.id, companyId));
  }
}
