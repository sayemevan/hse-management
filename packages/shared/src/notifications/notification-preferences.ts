import { z } from 'zod';

import {
  CATEGORY_RULES,
  EMAIL_CHOICES,
  type EmailChoice,
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
} from './notification-registry';

/** PLT-48: one stored row; `null` = no choice made. */
export interface NotificationChoice {
  inApp: boolean | null;
  email: EmailChoice | null;
}
export type NotificationChoices = Partial<Record<NotificationCategory, NotificationChoice>>;

export type PreferenceSource = 'own' | 'company' | 'platform';

export interface NotificationPreferenceDto {
  category: NotificationCategory;
  inApp: boolean;
  /** `null` when the category has no email switch. */
  email: EmailChoice | null;
  /** Where the values come from: `own` as soon as one of the two is the person's own. */
  source: PreferenceSource;
  canTurnOff: boolean;
  hasEmail: boolean;
}

/** PLT-48 FR-2: own choice, else the company's default, else the platform's. */
export function resolvePreferences(
  company: NotificationChoices,
  own: NotificationChoices = {},
): NotificationPreferenceDto[] {
  return NOTIFICATION_CATEGORIES.map((category) => {
    const rule = CATEGORY_RULES[category];
    const ownRow = own[category];
    const companyRow = company[category];
    const has = (row: NotificationChoice | undefined) =>
      row !== undefined && (row.inApp !== null || row.email !== null);
    return {
      category,
      inApp: rule.canTurnOff ? (ownRow?.inApp ?? companyRow?.inApp ?? true) : true,
      email: rule.email === null ? null : (ownRow?.email ?? companyRow?.email ?? rule.email),
      source: has(ownRow) ? 'own' : has(companyRow) ? 'company' : 'platform',
      canTurnOff: rule.canTurnOff,
      hasEmail: rule.email !== null,
    };
  });
}

/** PLT-48 § Validation. `null` clears a choice; a field left out stays as it is. */
export const notificationPreferencesRequestSchema = z.object({
  items: z
    .array(
      z
        .object({
          category: z.enum(NOTIFICATION_CATEGORIES),
          inApp: z.boolean().nullable().optional(),
          email: z.enum(EMAIL_CHOICES).nullable().optional(),
        })
        .superRefine((item, ctx) => {
          const rule = CATEGORY_RULES[item.category];
          if (item.inApp === false && !rule.canTurnOff)
            ctx.addIssue({ code: 'custom', path: ['inApp'], message: 'alwaysOn' });
          if (item.email && rule.email === null)
            ctx.addIssue({ code: 'custom', path: ['email'], message: 'noEmail' });
        }),
    )
    .min(1)
    .max(NOTIFICATION_CATEGORIES.length)
    .refine((items) => new Set(items.map((item) => item.category)).size === items.length, 'duplicate'),
});
export type NotificationPreferencesRequest = z.input<typeof notificationPreferencesRequestSchema>;
