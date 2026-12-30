import {
  ATTENDANCE_STATES,
  ATTENDEE_KINDS,
  type LocalizedText,
  QUESTION_STATES,
  SIGNATURE_METHODS,
  TOOLBOX_TALK_CATEGORIES,
  TOOLBOX_TALK_FILE_KINDS,
  TOOLBOX_TALK_SHIFTS,
  TOOLBOX_TALK_STATUSES,
  TOOLBOX_TALK_TOPIC_STATUSES,
} from '@hse/shared';
import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { primaryKey } from '../../database/columns';
import { project } from '../project';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });
const audit = () => ({
  createdAt: timestamp('created_at').notNull(),
  createdBy: text('created_by'),
  updatedAt: timestamp('updated_at').notNull(),
  updatedBy: text('updated_by'),
});

/** A question raised in the meeting (US-088). */
export interface StoredQuestion {
  key: string;
  text: string;
  state: (typeof QUESTION_STATES)[number];
  answer: string | null;
  actionId: string | null;
}

/** O-244: appended to a Completed talk, never changed. */
export interface StoredAddendum {
  text: string;
  by: string;
  at: number;
}

/** US-086 (O-234): a company topic. Never deleted once used; retired instead. */
export const toolboxTalkTopic = sqliteTable(
  'toolbox_talk_topic',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    title: text('title', { mode: 'json' }).$type<LocalizedText>().notNull(),
    keyPoints: text('key_points', { mode: 'json' }).$type<LocalizedText[]>().notNull(),
    category: text('category', { enum: TOOLBOX_TALK_CATEGORIES }).notNull(),
    durationMinutes: integer('duration_minutes'),
    referenceFileId: text('reference_file_id'),
    status: text('status', { enum: TOOLBOX_TALK_TOPIC_STATUSES }).notNull(),
    searchKey: text('search_key').notNull(),
    seedKey: text('seed_key'),
    ...audit(),
  },
  (table) => [
    index('toolbox_talk_topic_company_idx').on(table.companyId, table.status),
    uniqueIndex('toolbox_talk_topic_seed_unique').on(table.companyId, table.seedKey),
  ],
);

/**
 * PLT-37: one talk of one project. The topic is copied in (T-117). Never deleted; a Completed
 * talk never changes except for appended addenda (triggers).
 */
export const toolboxTalk = sqliteTable(
  'toolbox_talk',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => project.id),
    number: integer('number').notNull(),
    status: text('status', { enum: TOOLBOX_TALK_STATUSES }).notNull(),
    topicId: text('topic_id').references(() => toolboxTalkTopic.id),
    topicTitle: text('topic_title', { mode: 'json' }).$type<LocalizedText>().notNull(),
    topicPoints: text('topic_points', { mode: 'json' }).$type<LocalizedText[]>().notNull(),
    category: text('category', { enum: TOOLBOX_TALK_CATEGORIES }),
    coveredPoints: text('covered_points', { mode: 'json' }).$type<number[]>().notNull(),
    /** The day in the company time zone (filters) and the start instant (T-112). */
    talkDate: text('talk_date').notNull(),
    startsAt: timestamp('starts_at').notNull(),
    durationMinutes: integer('duration_minutes'),
    areaId: text('area_id'),
    locationId: text('location_id'),
    workZoneId: text('work_zone_id'),
    conductorId: text('conductor_id').notNull(),
    shift: text('shift', { enum: TOOLBOX_TALK_SHIFTS }),
    crewText: text('crew_text'),
    /** T-159: normalised text for search. */
    searchKey: text('search_key').notNull().default(''),
    additionalTopics: text('additional_topics', { mode: 'json' }).$type<string[]>().notNull(),
    discussionNotes: text('discussion_notes'),
    questions: text('questions', { mode: 'json' }).$type<StoredQuestion[]>().notNull(),
    copiedFromId: text('copied_from_id'),
    startedAt: timestamp('started_at'),
    startedBy: text('started_by'),
    completedAt: timestamp('completed_at'),
    completedBy: text('completed_by'),
    cancelledAt: timestamp('cancelled_at'),
    cancelledBy: text('cancelled_by'),
    cancelReason: text('cancel_reason'),
    addenda: text('addenda', { mode: 'json' }).$type<StoredAddendum[]>().notNull(),
    version: integer('version').notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex('toolbox_talk_number_unique').on(table.projectId, table.number),
    index('toolbox_talk_project_date_idx').on(table.projectId, table.talkDate),
    index('toolbox_talk_project_status_idx').on(table.projectId, table.status),
    index('toolbox_talk_conductor_idx').on(table.conductorId),
  ],
);

/** US-087: one person on the register. */
export const toolboxTalkAttendee = sqliteTable(
  'toolbox_talk_attendee',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    talkId: text('talk_id')
      .notNull()
      .references(() => toolboxTalk.id),
    kind: text('kind', { enum: ATTENDEE_KINDS }).notNull(),
    workforceMemberId: text('workforce_member_id'),
    userId: text('user_id'),
    name: text('name').notNull(),
    altName: text('alt_name'),
    employeeId: text('employee_id'),
    company: text('company'),
    jobPosition: text('job_position'),
    attendance: text('attendance', { enum: ATTENDANCE_STATES }).notNull(),
    arrivedLate: integer('arrived_late', { mode: 'boolean' }).notNull().default(false),
    note: text('note'),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by'),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    index('toolbox_talk_attendee_talk_idx').on(table.talkId),
    index('toolbox_talk_attendee_member_idx').on(table.workforceMemberId),
    index('toolbox_talk_attendee_user_idx').on(table.userId),
    uniqueIndex('toolbox_talk_attendee_member_unique')
      .on(table.talkId, table.workforceMemberId)
      .where(sql`workforce_member_id IS NOT NULL`),
    uniqueIndex('toolbox_talk_attendee_user_unique')
      .on(table.talkId, table.userId)
      .where(sql`user_id IS NOT NULL`),
  ],
);

/** US-089 (T-119, O-241): an attendee's or the conductor's signature. Cleared, never deleted. */
export const toolboxTalkSignature = sqliteTable(
  'toolbox_talk_signature',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    talkId: text('talk_id')
      .notNull()
      .references(() => toolboxTalk.id),
    /** Null for the conductor's signature. */
    attendeeId: text('attendee_id').references(() => toolboxTalkAttendee.id),
    role: text('role', { enum: ['attendee', 'conductor'] }).notNull(),
    method: text('method', { enum: SIGNATURE_METHODS }).notNull(),
    fileId: text('file_id'),
    reason: text('reason'),
    signedAt: timestamp('signed_at').notNull(),
    capturedBy: text('captured_by').notNull(),
    device: text('device'),
    clearedAt: timestamp('cleared_at'),
    clearedBy: text('cleared_by'),
  },
  (table) => [
    index('toolbox_talk_signature_talk_idx').on(table.talkId),
    uniqueIndex('toolbox_talk_signature_current_unique')
      .on(table.talkId, table.attendeeId)
      .where(sql`cleared_at IS NULL AND attendee_id IS NOT NULL`),
    uniqueIndex('toolbox_talk_signature_conductor_unique')
      .on(table.talkId)
      .where(sql`cleared_at IS NULL AND role = 'conductor'`),
  ],
);

/** T-118: a risk assessment revision briefed in the talk. */
export const toolboxTalkRiskAssessment = sqliteTable(
  'toolbox_talk_risk_assessment',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    talkId: text('talk_id')
      .notNull()
      .references(() => toolboxTalk.id),
    revisionId: text('revision_id').notNull(),
    seriesId: text('series_id').notNull(),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by'),
  },
  (table) => [
    index('toolbox_talk_risk_assessment_idx').on(table.talkId),
    index('toolbox_talk_risk_assessment_revision_idx').on(table.revisionId),
  ],
);

/** US-088 (O-246): photos, attachments and the paper register. */
export const toolboxTalkFile = sqliteTable(
  'toolbox_talk_file',
  {
    ...primaryKey(),
    companyId: text('company_id').notNull(),
    talkId: text('talk_id')
      .notNull()
      .references(() => toolboxTalk.id),
    fileId: text('file_id').notNull(),
    kind: text('kind', { enum: TOOLBOX_TALK_FILE_KINDS }).notNull(),
    caption: text('caption'),
    removedAt: timestamp('removed_at'),
    removedBy: text('removed_by'),
    createdAt: timestamp('created_at').notNull(),
    createdBy: text('created_by').notNull(),
  },
  (table) => [index('toolbox_talk_file_idx').on(table.talkId)],
);

export type ToolboxTalkTopicRow = typeof toolboxTalkTopic.$inferSelect;
export type ToolboxTalkRow = typeof toolboxTalk.$inferSelect;
export type ToolboxTalkAttendeeRow = typeof toolboxTalkAttendee.$inferSelect;
export type ToolboxTalkSignatureRow = typeof toolboxTalkSignature.$inferSelect;
export type ToolboxTalkRiskAssessmentRow = typeof toolboxTalkRiskAssessment.$inferSelect;
export type ToolboxTalkFileRow = typeof toolboxTalkFile.$inferSelect;
