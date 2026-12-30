import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Per-company number sequences (T-157): the company-wide twin of `record_counter`, for records
 * that belong to no project, such as documents of the company library.
 */
export const companyCounter = sqliteTable(
  'company_counter',
  {
    companyId: text('company_id').notNull(),
    kind: text('kind').notNull(),
    nextValue: integer('next_value').notNull(),
  },
  (table) => [primaryKey({ columns: [table.companyId, table.kind] })],
);
