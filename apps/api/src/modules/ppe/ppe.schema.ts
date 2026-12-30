import {
  PPE_ISSUE_STATUSES,
  PPE_MOVEMENT_KINDS,
  PPE_RECEIPT_METHODS,
  PPE_RECORD_STATUSES,
  PPE_REPLACE_REASONS,
  PPE_RETURN_CONDITIONS,
} from '@hse/shared';
import { sql } from 'drizzle-orm';
import { type AnySQLiteColumn, check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { primaryKey } from '../../database/columns';
import { project } from '../project';
import { workforceMember } from '../workforce';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const audit = () => ({
  createdAt: timestamp('created_at').notNull(),
  createdBy: text('created_by'),
  updatedAt: timestamp('updated_at').notNull(),
  updatedBy: text('updated_by'),
});

/** US-091 (O-249): company PPE categories. Retired, never deleted once used. */
export const ppeCategory = sqliteTable(
  'ppe_category',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    nameEn: text('name_en').notNull(),
    nameAr: text('name_ar').notNull(),
    nameKeyEn: text('name_key_en').notNull(),
    nameKeyAr: text('name_key_ar').notNull(),
    status: text('status', { enum: PPE_RECORD_STATUSES }).notNull(),
    position: integer('position').notNull(),
    seedKey: text('seed_key'),
    ...audit(),
  },
  (table) => [
    uniqueIndex('ppe_category_name_en_unique').on(table.companyId, table.nameKeyEn),
    uniqueIndex('ppe_category_name_ar_unique').on(table.companyId, table.nameKeyAr),
    uniqueIndex('ppe_category_seed_unique').on(table.companyId, table.seedKey),
  ],
);

/** US-091 (O-250): a catalogue item. */
export const ppeItem = sqliteTable(
  'ppe_item',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => ppeCategory.id),
    nameEn: text('name_en').notNull(),
    nameAr: text('name_ar').notNull(),
    nameKeyEn: text('name_key_en').notNull(),
    nameKeyAr: text('name_key_ar').notNull(),
    standard: text('standard'),
    sizes: text('sizes', { mode: 'json' }).$type<string[]>().notNull(),
    serviceLifeDays: integer('service_life_days'),
    noticeDays: integer('notice_days').notNull(),
    reusable: integer('reusable', { mode: 'boolean' }).notNull(),
    status: text('status', { enum: PPE_RECORD_STATUSES }).notNull(),
    seedKey: text('seed_key'),
    ...audit(),
  },
  (table) => [
    index('ppe_item_company_idx').on(table.companyId, table.status),
    uniqueIndex('ppe_item_name_en_unique').on(table.companyId, table.nameKeyEn),
    uniqueIndex('ppe_item_name_ar_unique').on(table.companyId, table.nameKeyAr),
    uniqueIndex('ppe_item_seed_unique').on(table.companyId, table.seedKey),
  ],
);

/** T-122, T-127: one project store row per item and size. On hand never below zero. */
export const ppeStock = sqliteTable(
  'ppe_stock',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id),
    itemId: text('item_id')
      .notNull()
      .references(() => ppeItem.id),
    /** `''` for one-size items. */
    size: text('size').notNull(),
    onHand: integer('on_hand').notNull(),
    threshold: integer('threshold').notNull().default(0),
    /** O-258: the low-stock notice was sent for the current crossing. */
    lowNotified: integer('low_notified', { mode: 'boolean' }).notNull().default(false),
    ...audit(),
  },
  (table) => [
    uniqueIndex('ppe_stock_unique').on(table.projectId, table.itemId, table.size),
    check('ppe_stock_on_hand_check', sql`${table.onHand} >= 0`),
  ],
);

/** T-123: the stock ledger. Never updated or deleted (triggers). */
export const ppeStockMovement = sqliteTable(
  'ppe_stock_movement',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    projectId: text('project_id').notNull(),
    stockId: text('stock_id')
      .notNull()
      .references(() => ppeStock.id),
    kind: text('kind', { enum: PPE_MOVEMENT_KINDS }).notNull(),
    /** Signed: + into the store, − out of it. */
    quantity: integer('quantity').notNull(),
    reason: text('reason'),
    reference: text('reference'),
    occurredOn: text('occurred_on').notNull(),
    issueId: text('issue_id'),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by'),
  },
  (table) => [
    index('ppe_stock_movement_stock_idx').on(table.stockId, table.createdAt),
    index('ppe_stock_movement_issue_idx').on(table.issueId),
  ],
);

/** US-092 – US-094 (T-124): one issue to one worker. Never deleted; identity never changes. */
export const ppeIssue = sqliteTable(
  'ppe_issue',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id),
    workforceMemberId: text('workforce_member_id')
      .notNull()
      .references(() => workforceMember.id),
    itemId: text('item_id')
      .notNull()
      .references(() => ppeItem.id),
    size: text('size').notNull(),
    quantity: integer('quantity').notNull(),
    issuedOn: text('issued_on').notNull(),
    expiresOn: text('expires_on'),
    serial: text('serial'),
    note: text('note'),
    status: text('status', { enum: PPE_ISSUE_STATUSES }).notNull(),
    receiptMethod: text('receipt_method', { enum: PPE_RECEIPT_METHODS }),
    receiptFileId: text('receipt_file_id'),
    receiptAt: timestamp('receipt_at'),
    receiptBy: text('receipt_by'),
    receiptDevice: text('receipt_device'),
    returnedOn: text('returned_on'),
    returnCondition: text('return_condition', { enum: PPE_RETURN_CONDITIONS }),
    returnNote: text('return_note'),
    replacedReason: text('replaced_reason', { enum: PPE_REPLACE_REASONS }),
    replacedNote: text('replaced_note'),
    voidReason: text('void_reason'),
    closedAt: timestamp('closed_at'),
    closedBy: text('closed_by'),
    replacesId: text('replaces_id').references((): AnySQLiteColumn => ppeIssue.id),
    splitFromId: text('split_from_id').references((): AnySQLiteColumn => ppeIssue.id),
    issuedBy: text('issued_by').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
    updatedBy: text('updated_by'),
  },
  (table) => [
    index('ppe_issue_project_idx').on(table.projectId, table.status, table.expiresOn),
    index('ppe_issue_member_idx').on(table.workforceMemberId, table.status),
    index('ppe_issue_replaces_idx').on(table.replacesId),
  ],
);

/** O-257: receipt signatures and photos of issues, returns and stock receipts. */
export const ppeFile = sqliteTable(
  'ppe_file',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    projectId: text('project_id').notNull(),
    ownerKind: text('owner_kind', { enum: ['issue', 'return', 'receipt'] }).notNull(),
    ownerId: text('owner_id').notNull(),
    fileId: text('file_id').notNull(),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [index('ppe_file_owner_idx').on(table.ownerKind, table.ownerId)],
);

export type PpeCategoryRow = typeof ppeCategory.$inferSelect;
export type PpeItemRow = typeof ppeItem.$inferSelect;
export type PpeStockRow = typeof ppeStock.$inferSelect;
export type PpeStockMovementRow = typeof ppeStockMovement.$inferSelect;
export type PpeIssueRow = typeof ppeIssue.$inferSelect;
export type PpeFileRow = typeof ppeFile.$inferSelect;
