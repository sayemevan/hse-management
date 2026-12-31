import { EMAIL_CHOICES, NOTIFICATION_CATEGORIES, NOTIFICATION_TYPES } from '@hse/shared';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { auditColumns, primaryKey } from '../../database/columns';

/**
 * T-184: `waiting` (the job hasn't looked at it), `for_summary` (in the next daily summary), `sent`,
 * `skipped` (no email: switched off, read, no access, or older than Sprint 19).
 */
export const EMAIL_STATES = ['waiting', 'for_summary', 'sent', 'skipped'] as const;
export type EmailState = (typeof EMAIL_STATES)[number];

/**
 * One row per recipient (PLT-17, T-40). A delivery record, not a business record: it has
 * `created_at` and `read_at` only, and is removed after one year (O-63).
 *
 * `read_at` equal to `created_at` = the person has switched this category off in the app: stored,
 * but never shown as unread (PLT-48 FR-3).
 */
export const notification = sqliteTable(
  'notification',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    recipientUserId: text('recipient_user_id').notNull(),
    type: text('type', { enum: NOTIFICATION_TYPES }).notNull(),
    params: text('params').notNull(),
    actorUserId: text('actor_user_id'),
    projectId: text('project_id'),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    readAt: integer('read_at', { mode: 'timestamp_ms' }),
    // The default is for the rows from before Sprint 19; the service always writes `waiting`.
    emailState: text('email_state', { enum: EMAIL_STATES }).notNull().default('skipped'),
  },
  (table) => [
    index('notification_recipient_created_idx').on(table.recipientUserId, table.createdAt),
    index('notification_recipient_unread_idx').on(table.recipientUserId, table.readAt),
    index('notification_created_idx').on(table.createdAt),
    index('notification_email_idx').on(table.emailState, table.createdAt),
  ],
);

/** PLT-48: a person's choice for one category, only where it differs from the company's. */
export const notificationPreference = sqliteTable(
  'notification_preference',
  {
    ...primaryKey(),
    userId: text('user_id').notNull(),
    category: text('category', { enum: NOTIFICATION_CATEGORIES }).notNull(),
    inApp: integer('in_app', { mode: 'boolean' }),
    email: text('email', { enum: EMAIL_CHOICES }),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [uniqueIndex('notification_preference_unique').on(table.userId, table.category)],
);

/** PLT-48: a company's default for one category, only where it differs from the platform's. */
export const companyNotificationDefault = sqliteTable(
  'company_notification_default',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    category: text('category', { enum: NOTIFICATION_CATEGORIES }).notNull(),
    inApp: integer('in_app', { mode: 'boolean' }),
    email: text('email', { enum: EMAIL_CHOICES }),
    ...auditColumns(),
  },
  (table) => [
    uniqueIndex('company_notification_default_unique').on(table.companyId, table.category),
  ],
);

export type NotificationRow = typeof notification.$inferSelect;
