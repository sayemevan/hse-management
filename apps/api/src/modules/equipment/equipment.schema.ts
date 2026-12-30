import {
  EQUIPMENT_CERTIFICATE_TYPES,
  EQUIPMENT_EVIDENCE_KINDS,
  EQUIPMENT_FILE_OWNERS,
  EQUIPMENT_HOLD_KINDS,
  EQUIPMENT_INTERVAL_UNITS,
  EQUIPMENT_MAINTENANCE_KINDS,
  EQUIPMENT_OWNERSHIPS,
  EQUIPMENT_RETIRE_REASONS,
  type EquipmentCertificateType,
  type EquipmentDefaultSchedule,
} from '@hse/shared';
import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import { primaryKey } from '../../database/columns';
import { place, project } from '../project';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const audit = () => ({
  createdAt: timestamp('created_at').notNull(),
  createdBy: text('created_by'),
  updatedAt: timestamp('updated_at').notNull(),
  updatedBy: text('updated_by'),
});

/** US-095 (O-264): company equipment categories. Retired, never deleted. */
export const equipmentCategory = sqliteTable(
  'equipment_category',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    nameEn: text('name_en'),
    nameAr: text('name_ar'),
    nameKeyEn: text('name_key_en'),
    nameKeyAr: text('name_key_ar'),
    status: text('status', { enum: ['active', 'retired'] }).notNull(),
    defaultSchedules: text('default_schedules', { mode: 'json' })
      .$type<EquipmentDefaultSchedule[]>()
      .notNull(),
    requiredCertificates: text('required_certificates', { mode: 'json' })
      .$type<EquipmentCertificateType[]>()
      .notNull(),
    /** US-108 (T-146): listed as emergency equipment. */
    emergency: integer('emergency', { mode: 'boolean' }).notNull().default(false),
    position: integer('position').notNull(),
    seedKey: text('seed_key'),
    ...audit(),
  },
  (table) => [
    uniqueIndex('equipment_category_name_en_unique').on(table.companyId, table.nameKeyEn),
    uniqueIndex('equipment_category_name_ar_unique').on(table.companyId, table.nameKeyAr),
    uniqueIndex('equipment_category_seed_unique').on(table.companyId, table.seedKey),
  ],
);

/** US-095 (O-265): one physical item. The availability isn't stored (T-132). */
export const equipment = sqliteTable(
  'equipment',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    code: text('code').notNull(),
    /** The code in lower case: unique in the company, ignoring case. */
    codeKey: text('code_key').notNull(),
    name: text('name').notNull(),
    /** Code, name and serial number, normalised (T-52). */
    searchKey: text('search_key').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => equipmentCategory.id),
    manufacturer: text('manufacturer'),
    model: text('model'),
    serial: text('serial'),
    serialKey: text('serial_key'),
    year: integer('year'),
    capacity: text('capacity'),
    ownership: text('ownership', { enum: EQUIPMENT_OWNERSHIPS }).notNull(),
    ownerName: text('owner_name'),
    description: text('description'),
    retiredAt: timestamp('retired_at'),
    retiredBy: text('retired_by'),
    retireReason: text('retire_reason', { enum: EQUIPMENT_RETIRE_REASONS }),
    retireNote: text('retire_note'),
    version: integer('version').notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex('equipment_code_unique').on(table.companyId, table.codeKey),
    index('equipment_serial_idx').on(table.companyId, table.serialKey),
    index('equipment_category_idx').on(table.categoryId),
  ],
);

/** T-135: dated rows; the last day (`to_on`) is included. */
export const equipmentAssignment = sqliteTable(
  'equipment_assignment',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    equipmentId: text('equipment_id')
      .notNull()
      .references(() => equipment.id),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id),
    fromOn: text('from_on').notNull(),
    toOn: text('to_on'),
    areaId: text('area_id').references(() => place.id),
    locationId: text('location_id').references(() => place.id),
    workZoneId: text('work_zone_id').references(() => place.id),
    ...audit(),
  },
  (table) => [
    index('equipment_assignment_project_idx').on(table.projectId, table.toOn),
    index('equipment_assignment_equipment_idx').on(table.equipmentId),
    uniqueIndex('equipment_assignment_open_unique')
      .on(table.projectId, table.equipmentId)
      .where(sql`${table.toOn} is null`),
  ],
);

/** T-133. */
export const equipmentSchedule = sqliteTable(
  'equipment_schedule',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    equipmentId: text('equipment_id')
      .notNull()
      .references(() => equipment.id),
    /** An inspection template; no foreign key, read through `InspectionDirectory`. */
    templateId: text('template_id').notNull(),
    intervalUnit: text('interval_unit', {
      enum: EQUIPMENT_INTERVAL_UNITS,
    }).notNull(),
    intervalCount: integer('interval_count').notNull(),
    noticeDays: integer('notice_days').notNull(),
    firstDueOn: text('first_due_on').notNull(),
    lastDoneOn: text('last_done_on'),
    lastInspectionId: text('last_inspection_id'),
    nextDueOn: text('next_due_on').notNull(),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    stoppedAt: timestamp('stopped_at'),
    stoppedBy: text('stopped_by'),
    version: integer('version').notNull().default(1),
    ...audit(),
  },
  (table) => [
    index('equipment_schedule_due_idx').on(table.active, table.nextDueOn),
    uniqueIndex('equipment_schedule_active_unique')
      .on(table.equipmentId, table.templateId)
      .where(sql`${table.active} = 1`),
  ],
);

/** T-134: a renewal is a new row; replaced and voided rows are never reminded. */
export const equipmentCertificate = sqliteTable(
  'equipment_certificate',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    equipmentId: text('equipment_id')
      .notNull()
      .references(() => equipment.id),
    type: text('type', { enum: EQUIPMENT_CERTIFICATE_TYPES }).notNull(),
    typeName: text('type_name'),
    number: text('number'),
    issuer: text('issuer').notNull(),
    issuedOn: text('issued_on').notNull(),
    expiresOn: text('expires_on'),
    replacesId: text('replaces_id').references((): AnySQLiteColumn => equipmentCertificate.id),
    replacedAt: timestamp('replaced_at'),
    voidedAt: timestamp('voided_at'),
    voidedBy: text('voided_by'),
    voidReason: text('void_reason'),
    ...audit(),
  },
  (table) => [
    index('equipment_certificate_equipment_idx').on(table.equipmentId, table.expiresOn),
    uniqueIndex('equipment_certificate_replaces_unique').on(table.replacesId),
  ],
);

/** O-277: work already done. Never edited, only voided. */
export const equipmentMaintenance = sqliteTable(
  'equipment_maintenance',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    equipmentId: text('equipment_id')
      .notNull()
      .references(() => equipment.id),
    /** Where it was recorded; null from the company register. */
    projectId: text('project_id'),
    kind: text('kind', { enum: EQUIPMENT_MAINTENANCE_KINDS }).notNull(),
    doneOn: text('done_on').notNull(),
    description: text('description').notNull(),
    doneBy: text('done_by').notNull(),
    reference: text('reference'),
    voidedAt: timestamp('voided_at'),
    voidedBy: text('voided_by'),
    voidReason: text('void_reason'),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [index('equipment_maintenance_equipment_idx').on(table.equipmentId, table.doneOn)],
);

/** T-132, US-100: an open row is a reason not to use the equipment. */
export const equipmentHold = sqliteTable(
  'equipment_hold',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    equipmentId: text('equipment_id')
      .notNull()
      .references(() => equipment.id),
    projectId: text('project_id'),
    kind: text('kind', { enum: EQUIPMENT_HOLD_KINDS }).notNull(),
    inspectionId: text('inspection_id'),
    description: text('description'),
    openedAt: timestamp('opened_at').notNull(),
    openedBy: text('opened_by').notNull(),
    closedAt: timestamp('closed_at'),
    closedBy: text('closed_by'),
    closeKind: text('close_kind', { enum: ['corrected', 'released'] }),
    closeNote: text('close_note'),
    evidenceKind: text('evidence_kind', { enum: EQUIPMENT_EVIDENCE_KINDS }),
    evidenceId: text('evidence_id'),
    version: integer('version').notNull().default(1),
  },
  (table) => [
    index('equipment_hold_equipment_idx').on(table.equipmentId, table.closedAt),
    uniqueIndex('equipment_hold_inspection_unique')
      .on(table.inspectionId)
      .where(sql`${table.closedAt} is null`),
  ],
);

/** O-280: files of an item (photos), a certificate, a maintenance record or a hold. */
export const equipmentFile = sqliteTable(
  'equipment_file',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    equipmentId: text('equipment_id')
      .notNull()
      .references(() => equipment.id),
    ownerKind: text('owner_kind', { enum: EQUIPMENT_FILE_OWNERS }).notNull(),
    ownerId: text('owner_id').notNull(),
    fileId: text('file_id').notNull(),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [
    index('equipment_file_owner_idx').on(table.equipmentId, table.ownerKind, table.ownerId),
  ],
);

export type EquipmentCategoryRow = typeof equipmentCategory.$inferSelect;
export type EquipmentRow = typeof equipment.$inferSelect;
export type EquipmentAssignmentRow = typeof equipmentAssignment.$inferSelect;
export type EquipmentScheduleRow = typeof equipmentSchedule.$inferSelect;
export type EquipmentCertificateRow = typeof equipmentCertificate.$inferSelect;
export type EquipmentMaintenanceRow = typeof equipmentMaintenance.$inferSelect;
export type EquipmentHoldRow = typeof equipmentHold.$inferSelect;
export type EquipmentFileRow = typeof equipmentFile.$inferSelect;
