import { REPORT_FAILURES, REPORT_FORMATS, REPORT_RUN_STATES } from '@hse/shared';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { primaryKey } from '../../database/columns';
import { company } from '../company';
import { user } from '../identity';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });

/**
 * PLT-45 (T-170): one requested file. It keeps the filters with their resolved dates and projects,
 * and the finished file with its checksum. A trigger refuses any change to a finished run, except
 * `file_removed_at` after 12 months (O-341).
 */
export const reportRun = sqliteTable(
  'report_run',
  {
    ...primaryKey(),
    companyId: text('company_id')
      .notNull()
      .references(() => company.id),
    /** The person who asked; only they can open the file (O-342). */
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    reportKey: text('report_key').notNull(),
    format: text('format', { enum: REPORT_FORMATS }).notNull(),
    language: text('language', { enum: ['en', 'ar'] }).notNull(),
    /** The report's own filters, as the person chose them. */
    filters: text('filters', { mode: 'json' }).$type<Record<string, string>>().notNull(),
    dateFrom: text('date_from'),
    dateTo: text('date_to'),
    /** The projects covered; null for a company report. */
    projectIds: text('project_ids', { mode: 'json' }).$type<string[]>(),
    /** Company permissions the content depends on (medical dates, US-114). */
    needs: text('needs', { mode: 'json' }).$type<string[]>(),
    /** The report of one record: its id, and its reference as it was. */
    recordId: text('record_id'),
    recordReference: text('record_reference'),
    state: text('state', { enum: REPORT_RUN_STATES }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    rowCount: integer('row_count'),
    fileId: text('file_id'),
    /** Copies of the file's facts: they outlive the file itself. */
    fileName: text('file_name'),
    sizeBytes: integer('size_bytes'),
    checksum: text('checksum'),
    errorCode: text('error_code', { enum: REPORT_FAILURES }),
    fileRemovedAt: timestamp('file_removed_at'),
    createdAt: timestamp('created_at').notNull(),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
  },
  (table) => [
    index('report_run_user_idx').on(table.userId, table.createdAt),
    index('report_run_state_idx').on(table.state, table.createdAt),
  ],
);
export type ReportRunRow = typeof reportRun.$inferSelect;
