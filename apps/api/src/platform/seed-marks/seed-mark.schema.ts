import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Sprint 16 (PLT-41): company starter data that is added once to companies that already use a
 * module. The mark is written with the data, also when an entry was skipped (name taken, list
 * full), so nothing is tried again on every read.
 */
export const seedMark = sqliteTable(
  'seed_mark',
  {
    companyId: text('company_id').notNull(),
    key: text('key').notNull(),
    /** Seed keys that were skipped. */
    skipped: text('skipped', { mode: 'json' }).$type<string[]>().notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.companyId, table.key] })],
);
