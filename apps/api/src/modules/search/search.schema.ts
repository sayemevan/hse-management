import { FILTER_LISTS } from '@hse/shared';
import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { primaryKey } from '../../database/columns';
import { project } from '../project';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });

/** US-081 (T-163): a user's own named filters for one list. Parameters only, never SQL or a URL. */
export const savedFilter = sqliteTable(
  'saved_filter',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    userId: text('user_id').notNull(),
    listKey: text('list_key', { enum: FILTER_LISTS }).notNull(),
    /** Set when a value belongs to one project. */
    projectId: text('project_id').references(() => project.id),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    params: text('params', { mode: 'json' }).$type<Record<string, string>>().notNull(),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by'),
    updatedAt: timestamp('updated_at').notNull(),
    updatedBy: text('updated_by'),
  },
  (table) => [
    uniqueIndex('saved_filter_name_unique').on(table.userId, table.listKey, table.nameKey),
    uniqueIndex('saved_filter_default_unique')
      .on(table.userId, table.listKey)
      .where(sql`${table.isDefault} = 1`),
  ],
);
export type SavedFilterRow = typeof savedFilter.$inferSelect;
