import {
  CATEGORY_RULES,
  generateId,
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
  type NotificationChoice,
  type NotificationChoices,
  type NotificationPreferenceDto,
  notificationPreferencesRequestSchema,
  resolvePreferences,
} from '@hse/shared';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';

import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import { companyNotificationDefault, notificationPreference } from './notification.schema';

export type PreferenceItems = z.output<typeof notificationPreferencesRequestSchema>['items'];

const toChoices = (
  rows: readonly (NotificationChoice & { category: NotificationCategory })[],
): NotificationChoices =>
  Object.fromEntries(rows.map(({ category, inApp, email }) => [category, { inApp, email }]));

/**
 * PLT-48: what a person chose, what their company chose, and what that means together. The only
 * code that touches the two tables. A value equal to what holds anyway isn't stored (T-183).
 */
export class NotificationPreferences {
  constructor(
    private readonly db: Database,
    private readonly clock: () => number = Date.now,
  ) {}

  async company(companyId: string): Promise<NotificationChoices> {
    return toChoices(
      await this.db
        .select()
        .from(companyNotificationDefault)
        .where(eq(companyNotificationDefault.companyId, companyId))
        .all(),
    );
  }

  async own(userId: string): Promise<NotificationChoices> {
    return toChoices(
      await this.db
        .select()
        .from(notificationPreference)
        .where(eq(notificationPreference.userId, userId))
        .all(),
    );
  }

  /** FR-2, for one person. */
  async forUser(userId: string, companyId: string): Promise<NotificationPreferenceDto[]> {
    const [company, own] = await Promise.all([this.company(companyId), this.own(userId)]);
    return resolvePreferences(company, own);
  }

  /** The categories this person doesn't see in the app now (FR-3). */
  async hidden(userId: string, companyId: string): Promise<NotificationCategory[]> {
    return (await this.forUser(userId, companyId))
      .filter((preference) => !preference.inApp)
      .map((preference) => preference.category);
  }

  /** Statements for a person's changes. A field left out stays; `null` clears it. */
  async saveOwn(userId: string, companyId: string, items: PreferenceItems): Promise<Statement[]> {
    const [company, own] = await Promise.all([this.company(companyId), this.own(userId)]);
    const defaults = resolvePreferences(company);
    const updatedAt = new Date(this.clock());
    return items.map((item) => {
      const choice = merged(item, own[item.category], defaults);
      const key = and(
        eq(notificationPreference.userId, userId),
        eq(notificationPreference.category, item.category),
      );
      if (choice.inApp === null && choice.email === null)
        return this.db.delete(notificationPreference).where(key);
      return this.db
        .insert(notificationPreference)
        .values({ id: generateId(), userId, category: item.category, ...choice, updatedAt })
        .onConflictDoUpdate({
          target: [notificationPreference.userId, notificationPreference.category],
          set: { ...choice, updatedAt },
        });
    });
  }

  /** Statements for a company's defaults, and what they were and will be. */
  async saveCompany(companyId: string, actorId: string, items: PreferenceItems) {
    const before = await this.company(companyId);
    const platform = resolvePreferences({});
    const at = new Date(this.clock());
    const after: NotificationChoices = { ...before };
    const statements = items.map((item): Statement => {
      const choice = merged(item, before[item.category], platform);
      after[item.category] = choice;
      const key = and(
        eq(companyNotificationDefault.companyId, companyId),
        eq(companyNotificationDefault.category, item.category),
      );
      if (choice.inApp === null && choice.email === null)
        return this.db.delete(companyNotificationDefault).where(key);
      return this.db
        .insert(companyNotificationDefault)
        .values({
          id: generateId(),
          companyId,
          category: item.category,
          ...choice,
          createdAt: at,
          createdBy: actorId,
          updatedAt: at,
          updatedBy: actorId,
        })
        .onConflictDoUpdate({
          target: [companyNotificationDefault.companyId, companyNotificationDefault.category],
          set: { ...choice, updatedAt: at, updatedBy: actorId },
        });
    });
    return { statements, before: resolvePreferences(before), after: resolvePreferences(after) };
  }
}

function merged(
  item: PreferenceItems[number],
  present: NotificationChoice | undefined,
  defaults: readonly NotificationPreferenceDto[],
): NotificationChoice {
  const standard = defaults.find((row) => row.category === item.category);
  const inApp = item.inApp === undefined ? (present?.inApp ?? null) : item.inApp;
  const email = item.email === undefined ? (present?.email ?? null) : item.email;
  return {
    inApp: inApp === standard?.inApp ? null : inApp,
    email: email === standard?.email ? null : email,
  };
}

/** Categories that can be hidden at all: only these need a look at the preferences on writing. */
export const HIDEABLE: ReadonlySet<NotificationCategory> = new Set(
  NOTIFICATION_CATEGORIES.filter((category) => CATEGORY_RULES[category].canTurnOff),
);
