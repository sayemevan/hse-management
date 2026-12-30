import {
  ACCOUNTED_FOR,
  CONTACT_GROUPS,
  type ContactRole,
  DRILL_CHECKS,
  DRILL_RESULTS,
  DRILL_STATUSES,
  DRILL_TYPES,
  EMERGENCY_OWNERS,
  type ExternalRole,
  PARTICIPANT_KINDS,
  PLAN_FOLLOWED,
  PLAN_LANGUAGES,
  PLAN_STATUSES,
  type PlanContent,
  RESPONSE_CLOSE_KINDS,
  RESPONSE_ENTRY_KINDS,
  RESPONSE_STATUSES,
  RESPONSE_TYPES,
  ROLL_CALL_RESULTS,
} from '@hse/shared';
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { primaryKey } from '../../database/columns';
import { place, project } from '../project';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const flag = (name: string) => integer(name, { mode: 'boolean' });
const audit = () => ({
  createdAt: timestamp('created_at').notNull(),
  createdBy: text('created_by').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
  updatedBy: text('updated_by').notNull(),
});
const onProject = () => ({
  companyId: text('company_id').notNull(),
  projectId: text('project_id')
    .notNull()
    .references(() => project.id),
});
const placed = () => ({
  areaId: text('area_id').references(() => place.id),
  locationId: text('location_id').references(() => place.id),
  workZoneId: text('work_zone_id').references(() => place.id),
});

/** US-106 (O-296). The name and phone are kept on the contact; removed with a flag. */
export const emergencyContact = sqliteTable(
  'emergency_contact',
  {
    ...primaryKey(),
    ...onProject(),
    group: text('contact_group', { enum: CONTACT_GROUPS }).notNull(),
    role: text('role').$type<ContactRole>().notNull(),
    roleName: text('role_name'),
    userId: text('user_id'),
    workforceMemberId: text('workforce_member_id'),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    phoneAlt: text('phone_alt'),
    hours: text('hours'),
    note: text('note'),
    position: integer('position').notNull(),
    removedAt: timestamp('removed_at'),
    removedBy: text('removed_by'),
    version: integer('version').notNull().default(1),
    ...audit(),
  },
  (table) => [index('emergency_contact_project_idx').on(table.projectId, table.position)],
);
export type EmergencyContactRow = typeof emergencyContact.$inferSelect;

/** US-107 (T-147): one row per plan revision. */
export const emergencyPlan = sqliteTable(
  'emergency_plan',
  {
    ...primaryKey(),
    ...onProject(),
    revision: integer('revision').notNull(),
    status: text('status', { enum: PLAN_STATUSES }).notNull(),
    language: text('language', { enum: PLAN_LANGUAGES }).notNull(),
    content: text('content', { mode: 'json' }).$type<PlanContent>().notNull(),
    changeNote: text('change_note'),
    fireIntervalMonths: integer('fire_interval_months').notNull(),
    evacuationIntervalMonths: integer('evacuation_interval_months').notNull(),
    reviewOn: text('review_on'),
    /** Everyone who created, edited or submitted this revision: none of them approves it. */
    editorIds: text('editor_ids', { mode: 'json' }).$type<string[]>().notNull(),
    submittedAt: timestamp('submitted_at'),
    submittedBy: text('submitted_by'),
    returnedAt: timestamp('returned_at'),
    returnedBy: text('returned_by'),
    returnReason: text('return_reason'),
    approvedAt: timestamp('approved_at'),
    approvedBy: text('approved_by'),
    selfApproved: flag('self_approved').notNull().default(false),
    supersededAt: timestamp('superseded_at'),
    version: integer('version').notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex('emergency_plan_revision_unique').on(table.projectId, table.revision),
    uniqueIndex('emergency_plan_open_unique')
      .on(table.projectId)
      .where(sql`${table.status} in ('draft', 'submitted')`),
    uniqueIndex('emergency_plan_approved_unique')
      .on(table.projectId)
      .where(sql`${table.status} = 'approved'`),
    index('emergency_plan_status_idx').on(table.projectId, table.status),
    index('emergency_plan_review_idx').on(table.status, table.reviewOn),
  ],
);
export type EmergencyPlanRow = typeof emergencyPlan.$inferSelect;

/** US-109 (T-148). `closed_at` drills are read-only (a trigger refuses changes). */
export const emergencyDrill = sqliteTable(
  'emergency_drill',
  {
    ...primaryKey(),
    ...onProject(),
    number: integer('number').notNull(),
    type: text('type', { enum: DRILL_TYPES }).notNull(),
    title: text('title').notNull(),
    /** T-159: normalised text for search. */
    searchKey: text('search_key').notNull().default(''),
    status: text('status', { enum: DRILL_STATUSES }).notNull(),
    scenarioKey: text('scenario_key'),
    /** Copies from the plan, as they were. */
    scenarioTitle: text('scenario_title'),
    assemblyPoints: text('assembly_points', { mode: 'json' })
      .$type<{ key: string; name: string }[]>()
      .notNull(),
    ...placed(),
    coordinatorId: text('coordinator_id').notNull(),
    observerIds: text('observer_ids', { mode: 'json' }).$type<string[]>().notNull(),
    announced: flag('announced').notNull(),
    objectives: text('objectives'),
    plannedAt: timestamp('planned_at'),
    heldAt: timestamp('held_at'),
    alarmAt: timestamp('alarm_at'),
    accountedAt: timestamp('accounted_at'),
    endedAt: timestamp('ended_at'),
    alarmHeard: text('alarm_heard', { enum: DRILL_CHECKS }),
    routesClear: text('routes_clear', { enum: DRILL_CHECKS }),
    equipmentWorked: text('equipment_worked', { enum: DRILL_CHECKS }),
    countsAsEvacuation: flag('counts_as_evacuation').notNull().default(false),
    result: text('result', { enum: DRILL_RESULTS }),
    wentWell: text('went_well'),
    wentBadly: text('went_badly'),
    closedAt: timestamp('closed_at'),
    closedBy: text('closed_by'),
    cancelledAt: timestamp('cancelled_at'),
    cancelledBy: text('cancelled_by'),
    cancelReason: text('cancel_reason'),
    version: integer('version').notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex('emergency_drill_number_unique').on(table.projectId, table.number),
    index('emergency_drill_type_idx').on(table.projectId, table.type, table.status),
    index('emergency_drill_planned_idx').on(table.projectId, table.plannedAt),
  ],
);
export type EmergencyDrillRow = typeof emergencyDrill.$inferSelect;

/** Doc 28 rule 2: people as they were on the day, or a headcount row. */
export const emergencyDrillParticipant = sqliteTable(
  'emergency_drill_participant',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    drillId: text('drill_id')
      .notNull()
      .references(() => emergencyDrill.id),
    kind: text('kind', { enum: PARTICIPANT_KINDS }).notNull(),
    workforceMemberId: text('workforce_member_id'),
    userId: text('user_id'),
    name: text('name').notNull(),
    altName: text('alt_name'),
    employeeId: text('employee_id'),
    company: text('company'),
    jobPosition: text('job_position'),
    count: integer('head_count'),
    result: text('result', { enum: ROLL_CALL_RESULTS }).notNull(),
    note: text('note'),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [
    index('emergency_drill_participant_drill_idx').on(table.drillId, table.position),
    uniqueIndex('emergency_drill_participant_member_unique').on(table.drillId, table.workforceMemberId),
    uniqueIndex('emergency_drill_participant_user_unique').on(table.drillId, table.userId),
  ],
);
export type EmergencyDrillParticipantRow = typeof emergencyDrillParticipant.$inferSelect;

/** US-109, US-110: found in a drill or a response; the source of `emergency` actions (T-57). */
export const emergencyImprovement = sqliteTable(
  'emergency_improvement',
  {
    ...primaryKey(),
    ...onProject(),
    ownerKind: text('owner_kind', { enum: ['drill', 'response'] }).notNull(),
    ownerId: text('owner_id').notNull(),
    seq: integer('seq').notNull(),
    text: text('text').notNull(),
    noActionReason: text('no_action_reason'),
    ...audit(),
  },
  (table) => [uniqueIndex('emergency_improvement_seq_unique').on(table.ownerId, table.seq)],
);
export type EmergencyImprovementRow = typeof emergencyImprovement.$inferSelect;

/** US-110 (T-148): how the site responded to a real emergency. */
export const emergencyResponse = sqliteTable(
  'emergency_response',
  {
    ...primaryKey(),
    ...onProject(),
    number: integer('number').notNull(),
    type: text('type', { enum: RESPONSE_TYPES }).notNull(),
    title: text('title').notNull(),
    status: text('status', { enum: RESPONSE_STATUSES }).notNull(),
    startedAt: timestamp('started_at').notNull(),
    startedBy: text('started_by').notNull(),
    ...placed(),
    endedAt: timestamp('ended_at'),
    services: text('services', { mode: 'json' }).$type<ExternalRole[]>(),
    evacuated: integer('evacuated'),
    accountedFor: text('accounted_for', { enum: ACCOUNTED_FOR }),
    planFollowed: text('plan_followed', { enum: PLAN_FOLLOWED }),
    planNote: text('plan_note'),
    /** The plan revision in force at the start time (T-147). */
    planRevisionId: text('plan_revision_id').references(() => emergencyPlan.id),
    outcome: text('outcome'),
    lessons: text('lessons'),
    safetyEventId: text('safety_event_id'),
    noEventReason: text('no_event_reason'),
    closeKind: text('close_kind', { enum: RESPONSE_CLOSE_KINDS }),
    closeReason: text('close_reason'),
    closedAt: timestamp('closed_at'),
    closedBy: text('closed_by'),
    version: integer('version').notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex('emergency_response_number_unique').on(table.projectId, table.number),
    index('emergency_response_status_idx').on(table.projectId, table.status),
    index('emergency_response_event_idx').on(table.safetyEventId),
  ],
);
export type EmergencyResponseRow = typeof emergencyResponse.$inferSelect;

/** T-150: append-only; a mistake is corrected by a new entry. */
export const emergencyResponseEntry = sqliteTable(
  'emergency_response_entry',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    responseId: text('response_id')
      .notNull()
      .references(() => emergencyResponse.id),
    kind: text('kind', { enum: RESPONSE_ENTRY_KINDS }).notNull(),
    text: text('text'),
    happenedAt: timestamp('happened_at').notNull(),
    correctsId: text('corrects_id'),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [index('emergency_response_entry_idx').on(table.responseId, table.happenedAt)],
);
export type EmergencyResponseEntryRow = typeof emergencyResponseEntry.$inferSelect;

/** PLT-42: a file of a plan, drill or response. A new plan revision links the same files. */
export const emergencyFile = sqliteTable(
  'emergency_file',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    ownerKind: text('owner_kind', { enum: EMERGENCY_OWNERS }).notNull(),
    ownerId: text('owner_id').notNull(),
    fileId: text('file_id').notNull(),
    removedAt: timestamp('removed_at'),
    removedBy: text('removed_by'),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [index('emergency_file_owner_idx').on(table.ownerId)],
);
export type EmergencyFileRow = typeof emergencyFile.$inferSelect;
