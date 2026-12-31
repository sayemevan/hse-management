import { DOCUMENT_ACCESS } from '@hse/shared';
import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey as compositeKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import { primaryKey } from '../../database/columns';
import { project } from '../project';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const audit = () => ({
  createdAt: timestamp('created_at').notNull(),
  createdBy: text('created_by'),
  updatedAt: timestamp('updated_at').notNull(),
  updatedBy: text('updated_by'),
});

/** US-076 (O-311): what a document is. Company-wide; retired, never deleted. */
export const documentCategory = sqliteTable(
  'document_category',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    nameEn: text('name_en'),
    nameAr: text('name_ar'),
    nameKeyEn: text('name_key_en'),
    nameKeyAr: text('name_key_ar'),
    status: text('status', { enum: ['active', 'retired'] }).notNull(),
    position: integer('position').notNull(),
    seedKey: text('seed_key'),
    ...audit(),
  },
  (table) => [
    uniqueIndex('document_category_name_en_unique').on(table.companyId, table.nameKeyEn),
    uniqueIndex('document_category_name_ar_unique').on(table.companyId, table.nameKeyAr),
    uniqueIndex('document_category_seed_unique').on(table.companyId, table.seedKey),
  ],
);
export type DocumentCategoryRow = typeof documentCategory.$inferSelect;

/** US-076 (O-312): where a document is kept. Up to three levels; `project_id` null = company. */
export const documentFolder = sqliteTable(
  'document_folder',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    projectId: text('project_id').references(() => project.id),
    parentId: text('parent_id'),
    /** The parent folder, or the top level of the library: names are unique inside it. */
    parentKey: text('parent_key').notNull(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    ...audit(),
  },
  (table) => [
    uniqueIndex('document_folder_name_unique').on(
      table.companyId,
      table.parentKey,
      table.nameKey,
    ),
  ],
);
export type DocumentFolderRow = typeof documentFolder.$inferSelect;

/**
 * PLT-43 (T-152): one document of the company library (`project_id` null) or of one project.
 * Never deleted: `deleted_at` hides it, and its files go after the recovery period (T-155).
 */
export const document = sqliteTable(
  'document',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    projectId: text('project_id').references(() => project.id),
    number: integer('number').notNull(),
    ownNumber: text('own_number'),
    ownNumberKey: text('own_number_key'),
    title: text('title').notNull(),
    /** T-186: of the document, not of a version. The last day it is valid. */
    expiresOn: text('expires_on'),
    description: text('description'),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => documentCategory.id),
    /** No foreign key: a deleted document may outlive its folder (US-076). */
    folderId: text('folder_id'),
    access: text('access', { enum: DOCUMENT_ACCESS }).notNull(),
    currentVersionId: text('current_version_id').notNull(),
    /** T-159: title, own number, description, tags and the current file name. */
    searchKey: text('search_key').notNull(),
    deletedAt: timestamp('deleted_at'),
    deletedBy: text('deleted_by'),
    deleteReason: text('delete_reason'),
    /** The recovery period ended and the files were handed to `files.purge` (T-155). */
    filesRemovedAt: timestamp('files_removed_at'),
    version: integer('version').notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex('document_number_project_unique')
      .on(table.projectId, table.number)
      .where(sql`${table.projectId} is not null`),
    uniqueIndex('document_number_company_unique')
      .on(table.companyId, table.number)
      .where(sql`${table.projectId} is null`),
    uniqueIndex('document_own_number_project_unique')
      .on(table.projectId, table.ownNumberKey)
      .where(sql`${table.projectId} is not null and ${table.deletedAt} is null`),
    uniqueIndex('document_own_number_company_unique')
      .on(table.companyId, table.ownNumberKey)
      .where(sql`${table.projectId} is null and ${table.deletedAt} is null`),
    index('document_library_idx').on(table.companyId, table.projectId, table.folderId),
    index('document_category_idx').on(table.companyId, table.categoryId),
    index('document_deleted_idx').on(table.deletedAt),
    index('document_expires_idx').on(table.expiresOn),
  ],
);
export type DocumentRow = typeof document.$inferSelect;

/** US-111 (T-153): one uploaded file. Triggers keep its file, number, checksum and author. */
export const documentVersion = sqliteTable(
  'document_version',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    documentId: text('document_id')
      .notNull()
      .references(() => document.id),
    number: integer('number').notNull(),
    fileId: text('file_id').notNull(),
    /** Copies of the file's facts: they outlive the file itself (O-317). */
    fileName: text('file_name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    checksum: text('checksum').notNull(),
    note: text('note'),
    /** The number of the version whose file was used again. */
    reusedFrom: integer('reused_from'),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [
    uniqueIndex('document_version_number_unique').on(table.documentId, table.number),
    index('document_version_checksum_idx').on(table.companyId, table.checksum),
  ],
);
export type DocumentVersionRow = typeof documentVersion.$inferSelect;

/** US-112 (O-316): a role or a person who may see a restricted document. */
export const documentGrant = sqliteTable(
  'document_access',
  {
    ...primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => document.id),
    kind: text('kind', { enum: ['role', 'user'] }).notNull(),
    /** A role code or a user id. */
    subject: text('subject').notNull(),
  },
  (table) => [
    uniqueIndex('document_access_unique').on(table.documentId, table.kind, table.subject),
    index('document_access_subject_idx').on(table.kind, table.subject),
  ],
);
export type DocumentGrantRow = typeof documentGrant.$inferSelect;

/** US-111: who is told about new versions. */
export const documentFollower = sqliteTable(
  'document_follower',
  {
    documentId: text('document_id')
      .notNull()
      .references(() => document.id),
    userId: text('user_id').notNull(),
    createdAt: timestamp('created_at').notNull(),
  },
  (table) => [compositeKey({ columns: [table.documentId, table.userId] })],
);
