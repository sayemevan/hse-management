import { WASTE_FILE_KINDS, WASTE_TREATMENTS, WASTE_UNITS } from '@hse/shared';
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { primaryKey } from '../../database/columns';
import { place, project } from '../project';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const audit = () => ({
  createdAt: timestamp('created_at').notNull(),
  createdBy: text('created_by'),
  updatedAt: timestamp('updated_at').notNull(),
  updatedBy: text('updated_by'),
});

/** US-103 (O-292): company waste types. Retired, never deleted. */
export const wasteType = sqliteTable(
  'waste_type',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    nameEn: text('name_en'),
    nameAr: text('name_ar'),
    nameKeyEn: text('name_key_en'),
    nameKeyAr: text('name_key_ar'),
    hazardous: integer('hazardous', { mode: 'boolean' }).notNull(),
    unit: text('unit', { enum: WASTE_UNITS }).notNull(),
    status: text('status', { enum: ['active', 'retired'] }).notNull(),
    position: integer('position').notNull(),
    seedKey: text('seed_key'),
    ...audit(),
  },
  (table) => [
    uniqueIndex('waste_type_name_en_unique').on(table.companyId, table.nameKeyEn),
    uniqueIndex('waste_type_name_ar_unique').on(table.companyId, table.nameKeyAr),
    uniqueIndex('waste_type_seed_unique').on(table.companyId, table.seedKey),
  ],
);
export type WasteTypeRow = typeof wasteType.$inferSelect;

/** US-103 (O-291): one load of waste that left the site. Never deleted; a mistake is voided. */
export const wasteRecord = sqliteTable(
  'waste_record',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id),
    number: integer('number').notNull(),
    collectedOn: text('collected_on').notNull(),
    typeId: text('type_id')
      .notNull()
      .references(() => wasteType.id),
    /** Copies of the type as it was. */
    typeNameEn: text('type_name_en'),
    typeNameAr: text('type_name_ar'),
    hazardous: integer('hazardous', { mode: 'boolean' }).notNull(),
    quantity: real('quantity').notNull(),
    unit: text('unit', { enum: WASTE_UNITS }).notNull(),
    collector: text('collector'),
    vehiclePlate: text('vehicle_plate'),
    destination: text('destination'),
    treatment: text('treatment', { enum: WASTE_TREATMENTS }).notNull(),
    documentNumber: text('document_number'),
    /** Collector, destination and document number, normalised (T-52). */
    searchKey: text('search_key').notNull(),
    areaId: text('area_id').references(() => place.id),
    locationId: text('location_id').references(() => place.id),
    workZoneId: text('work_zone_id').references(() => place.id),
    note: text('note'),
    voidedAt: timestamp('voided_at'),
    voidedBy: text('voided_by'),
    voidReason: text('void_reason'),
    version: integer('version').notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex('waste_record_number_unique').on(table.projectId, table.number),
    index('waste_record_collected_idx').on(table.projectId, table.collectedOn),
    index('waste_record_hazardous_idx').on(table.projectId, table.hazardous),
  ],
);
export type WasteRecordRow = typeof wasteRecord.$inferSelect;

export const wasteRecordFile = sqliteTable(
  'waste_record_file',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    recordId: text('record_id')
      .notNull()
      .references(() => wasteRecord.id),
    fileId: text('file_id').notNull(),
    kind: text('kind', { enum: WASTE_FILE_KINDS }).notNull(),
    removedAt: timestamp('removed_at'),
    removedBy: text('removed_by'),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [index('waste_record_file_record_idx').on(table.recordId, table.kind)],
);
export type WasteRecordFileRow = typeof wasteRecordFile.$inferSelect;
