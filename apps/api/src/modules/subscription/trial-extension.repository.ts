import { desc, eq } from 'drizzle-orm';

import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import {
  subscription,
  subscriptionExtension,
  type SubscriptionExtensionRow,
} from './subscription.schema';

/** US-116: the only code that writes `subscription_extension`, and moves a trial's end. */
export class TrialExtensionRepository {
  constructor(private readonly db: Database) {}

  list(companyId: string): Promise<SubscriptionExtensionRow[]> {
    return this.db
      .select()
      .from(subscriptionExtension)
      .where(eq(subscriptionExtension.companyId, companyId))
      .orderBy(desc(subscriptionExtension.createdAt))
      .all();
  }

  create(row: SubscriptionExtensionRow): Statement {
    return this.db.insert(subscriptionExtension).values(row);
  }

  moveEnd(subscriptionId: string, trialEndsAt: number, actorId: string, now: number): Statement {
    return this.db
      .update(subscription)
      .set({ trialEndsAt: new Date(trialEndsAt), updatedAt: new Date(now), updatedBy: actorId })
      .where(eq(subscription.id, subscriptionId));
  }
}
