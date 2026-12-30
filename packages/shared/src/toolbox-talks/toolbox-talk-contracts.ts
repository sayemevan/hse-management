import { z } from 'zod';

import { ACTION_PRIORITIES } from '../actions/action-contracts';
import type { LocalizedText } from '../inspections/inspection-contracts';
import type { RiskBandKey } from '../risk/risk-contracts';
import type { WorkforceStatus } from '../workforce/workforce-contracts';

/**
 * Toolbox Talk (Sprint 14: PLT-37, US-086 – US-090; D-71, D-72). Daily safety briefings of a
 * project: a topic copied from the company library (T-117), attendance from the project's
 * workforce (O-237), notes and questions raised (US-088), drawn signatures (T-119, O-241) and a
 * close step after which the talk is read-only (Doc 24 rule 4). The workflow is data (T-115).
 */

// ---- Fixed lists (O-234, O-236 – O-243) ------------------------------------------------------

export const TOOLBOX_TALK_STATUSES = ['draft', 'in_progress', 'completed'] as const;
export type ToolboxTalkStatus = (typeof TOOLBOX_TALK_STATUSES)[number];

export const TOOLBOX_TALK_CATEGORIES = [
  'general',
  'work_at_height',
  'hot_work',
  'lifting',
  'excavation',
  'electrical',
  'confined_space',
  'manual_handling',
  'ppe',
  'health_welfare',
  'environment',
  'emergency',
] as const;
export type ToolboxTalkCategory = (typeof TOOLBOX_TALK_CATEGORIES)[number];

export const TOOLBOX_TALK_SHIFTS = ['day', 'night', 'other'] as const;
export type ToolboxTalkShift = (typeof TOOLBOX_TALK_SHIFTS)[number];

export const TOOLBOX_TALK_TOPIC_STATUSES = ['active', 'retired'] as const;
export type ToolboxTalkTopicStatus = (typeof TOOLBOX_TALK_TOPIC_STATUSES)[number];

export const ATTENDANCE_STATES = ['expected', 'present', 'absent'] as const;
export type AttendanceState = (typeof ATTENDANCE_STATES)[number];

export const ATTENDEE_KINDS = ['workforce', 'user', 'visitor'] as const;
export type AttendeeKind = (typeof ATTENDEE_KINDS)[number];

export const SIGNATURE_METHODS = ['drawn', 'confirmed', 'unable'] as const;
export type SignatureMethod = (typeof SIGNATURE_METHODS)[number];

export const TOOLBOX_TALK_FILE_KINDS = ['photo', 'attachment', 'paper_register'] as const;
export type ToolboxTalkFileKind = (typeof TOOLBOX_TALK_FILE_KINDS)[number];

export const QUESTION_STATES = ['answered', 'follow_up'] as const;
export type QuestionState = (typeof QUESTION_STATES)[number];

export const TOOLBOX_TALK_LIMITS = {
  topicsMax: 200,
  titleMin: 3,
  titleMax: 120,
  keyPointsMin: 1,
  keyPointsMax: 15,
  keyPointMin: 3,
  keyPointMax: 300,
  topicDurationMin: 5,
  topicDurationMax: 60,
  topicDurationDefault: 15,
  durationMin: 5,
  durationMax: 120,
  /** O-236: a talk is dated at most this many days before or after today. */
  dateRangeDays: 7,
  crewTextMax: 200,
  additionalTopicsMax: 3,
  additionalTopicMin: 3,
  additionalTopicMax: 200,
  riskAssessmentsMax: 3,
  attendeesMax: 200,
  visitorNameMin: 3,
  visitorNameMax: 120,
  visitorCompanyMax: 120,
  attendeeNoteMax: 200,
  notesMax: 4000,
  questionsMax: 20,
  questionMin: 3,
  questionMax: 500,
  answerMax: 500,
  filesMax: 20,
  captionMax: 200,
  unableReasonMin: 5,
  unableReasonMax: 200,
  cancelReasonMin: 5,
  cancelReasonMax: 500,
  addendumMin: 5,
  addendumMax: 1000,
} as const;

/** O-246: photos, handouts and the paper register. */
export const TOOLBOX_TALK_FILE_RULES = {
  maxBytes: 10 * 1024 * 1024,
  contentTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
} as const;

/** O-234: the topic's reference handout. */
export const TOOLBOX_TALK_TOPIC_FILE_RULES = {
  maxBytes: 10 * 1024 * 1024,
  contentTypes: ['application/pdf'],
} as const;

// ---- Numbers (T-116) -------------------------------------------------------------------------

/** "RMX-02-TBT-0031". */
export function toolboxTalkReference(projectCode: string, number: number): string {
  return `${projectCode}-TBT-${String(number).padStart(4, '0')}`;
}

/** "RMX-02-TBT-0031", "TBT-0031", "0031" or "31" → 31. */
export function parseToolboxTalkNumber(search: string): number | null {
  const match = /(?:TBT-)?0*(\d{1,6})$/i.exec(search.trim());
  if (!match?.[1]) return null;
  const value = Number(match[1]);
  return value > 0 ? value : null;
}

// ---- Workflow as data (T-115) ----------------------------------------------------------------

export const TOOLBOX_TALK_TRANSITIONS = ['start', 'complete', 'cancel'] as const;
export type ToolboxTalkTransition = (typeof TOOLBOX_TALK_TRANSITIONS)[number];

export interface ToolboxTalkWorkflowStep {
  name: ToolboxTalkTransition;
  from: readonly ToolboxTalkStatus[];
  /** Null: a flag (Cancelled), the status stays. */
  to: ToolboxTalkStatus | null;
  actor: 'editor';
  offline: false;
}

export const TOOLBOX_TALK_WORKFLOW: readonly ToolboxTalkWorkflowStep[] = [
  { name: 'start', from: ['draft'], to: 'in_progress', actor: 'editor', offline: false },
  { name: 'complete', from: ['in_progress'], to: 'completed', actor: 'editor', offline: false },
  { name: 'cancel', from: ['draft', 'in_progress'], to: null, actor: 'editor', offline: false },
];

export interface ToolboxTalkActorFacts {
  /** Conductor, creator or `.manage` (T-120). */
  editor: boolean;
  manage: boolean;
  cancelled: boolean;
  /** A signature has been captured (cancel then needs `.manage`, PLT-37). */
  signed: boolean;
}

export function allowedToolboxTalkTransitions(
  status: ToolboxTalkStatus,
  facts: ToolboxTalkActorFacts,
): ToolboxTalkTransition[] {
  if (facts.cancelled) return [];
  return TOOLBOX_TALK_WORKFLOW.filter((step) => {
    if (!step.from.includes(status) || !facts.editor) return false;
    if (step.name === 'cancel' && facts.signed && !facts.manage) return false;
    return true;
  }).map((step) => step.name);
}

// ---- Readiness (T-117, O-243) ----------------------------------------------------------------

export type ToolboxTalkReadinessPart =
  | 'topic'
  | 'attendance'
  | 'expected'
  | 'signatures'
  | 'conductor';

export interface ToolboxTalkReadinessIssue {
  part: ToolboxTalkReadinessPart;
  /** How many people the part is about (unsigned attendees, expected rows). */
  count?: number;
}

export interface ToolboxTalkReadinessInput {
  topicTitle: LocalizedText | null;
  topicPoints: readonly LocalizedText[];
  attendees: readonly { id: string; attendance: AttendanceState }[];
  /** Attendee ids with a current signature (any method). */
  signedAttendeeIds: ReadonlySet<string>;
  paperRegister: boolean;
  conductorSigned: boolean;
}

function hasText(text: LocalizedText | null | undefined): boolean {
  return Boolean((text?.en ?? '').trim() || (text?.ar ?? '').trim());
}

/** What is missing to close a talk; empty when it can be completed. */
export function toolboxTalkReadiness(input: ToolboxTalkReadinessInput): ToolboxTalkReadinessIssue[] {
  const issues: ToolboxTalkReadinessIssue[] = [];
  if (!hasText(input.topicTitle) || !input.topicPoints.some(hasText)) issues.push({ part: 'topic' });
  const present = input.attendees.filter((a) => a.attendance === 'present');
  if (present.length === 0) issues.push({ part: 'attendance' });
  const expected = input.attendees.filter((a) => a.attendance === 'expected').length;
  if (expected > 0) issues.push({ part: 'expected', count: expected });
  if (!input.paperRegister) {
    const unsigned = present.filter((a) => !input.signedAttendeeIds.has(a.id)).length;
    if (unsigned > 0) issues.push({ part: 'signatures', count: unsigned });
  }
  if (!input.conductorSigned) issues.push({ part: 'conductor' });
  return issues;
}

/** O-236: the talk's date must be within ±7 days of today (both `YYYY-MM-DD`). */
export function toolboxTalkDateInRange(date: string, today: string): boolean {
  const day = Date.parse(`${date}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(day) || Number.isNaN(now)) return false;
  return Math.abs(day - now) <= TOOLBOX_TALK_LIMITS.dateRangeDays * 86_400_000;
}

// ---- Requests --------------------------------------------------------------------------------

const L = TOOLBOX_TALK_LIMITS;
const trimmed = (min: number, max: number) => z.string().trim().min(min, 'tooShort').max(max, 'tooLong');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'tooLong')
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();
const bool = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalidDate');
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'invalidTime');
const version = z.number().int().min(1);

/** One line in either or both languages (at least one). */
const localizedLine = (min: number, max: number) =>
  z
    .object({
      en: z.string().trim().max(max, 'tooLong').nullable().optional(),
      ar: z.string().trim().max(max, 'tooLong').nullable().optional(),
    })
    .transform((value) => ({ en: value.en?.trim() || null, ar: value.ar?.trim() || null }))
    .refine((value) => (value.en ?? value.ar ?? '').length >= min, { message: 'tooShort' })
    .refine((value) => value.en === null || value.en.length >= min, { message: 'tooShort' })
    .refine((value) => value.ar === null || value.ar.length >= min, { message: 'tooShort' });

const keyPoints = z
  .array(localizedLine(L.keyPointMin, L.keyPointMax))
  .min(L.keyPointsMin, 'tooFew')
  .max(L.keyPointsMax, 'tooMany');

export const toolboxTalkTopicRequestSchema = z.object({
  title: localizedLine(L.titleMin, L.titleMax),
  keyPoints,
  category: z.enum(TOOLBOX_TALK_CATEGORIES),
  durationMinutes: z.number().int().min(L.topicDurationMin).max(L.topicDurationMax).nullable().optional(),
});
export type ToolboxTalkTopicRequest = z.input<typeof toolboxTalkTopicRequestSchema>;

export const updateToolboxTalkTopicRequestSchema = toolboxTalkTopicRequestSchema.partial();
export type UpdateToolboxTalkTopicRequest = z.input<typeof updateToolboxTalkTopicRequestSchema>;

export const toolboxTalkTopicListQuerySchema = z.object({
  category: z.enum(TOOLBOX_TALK_CATEGORIES).optional(),
  status: z.enum(TOOLBOX_TALK_TOPIC_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
});
export type ToolboxTalkTopicListQuery = z.output<typeof toolboxTalkTopicListQuerySchema>;

const freeTopicSchema = z.object({
  title: localizedLine(L.titleMin, L.titleMax),
  keyPoints,
});

const placeSchema = z.object({
  areaId: z.uuid().nullable().optional(),
  locationId: z.uuid().nullable().optional(),
  workZoneId: z.uuid().nullable().optional(),
});

const headerFields = {
  date: isoDate,
  startTime: clock,
  durationMinutes: z.number().int().min(L.durationMin).max(L.durationMax).nullable().optional(),
  place: placeSchema.nullable().optional(),
  conductorId: z.uuid().optional(),
  shift: z.enum(TOOLBOX_TALK_SHIFTS).nullable().optional(),
  crewText: optionalText(L.crewTextMax),
  additionalTopics: z
    .array(trimmed(L.additionalTopicMin, L.additionalTopicMax))
    .max(L.additionalTopicsMax, 'tooMany')
    .optional(),
  riskAssessmentIds: z.array(z.uuid()).max(L.riskAssessmentsMax, 'tooMany').optional(),
};

export const createToolboxTalkRequestSchema = z.union([
  z.object({ topicId: z.uuid(), ...headerFields }),
  z.object({ freeTopic: freeTopicSchema, ...headerFields }),
  z.object({ copyFrom: z.uuid(), ...headerFields }),
]);
export type CreateToolboxTalkRequest = z.input<typeof createToolboxTalkRequestSchema>;

const questionSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,40}$/),
  text: trimmed(L.questionMin, L.questionMax),
  state: z.enum(QUESTION_STATES),
  answer: optionalText(L.answerMax),
});

export const updateToolboxTalkRequestSchema = z.object({
  version,
  date: isoDate.optional(),
  startTime: clock.optional(),
  durationMinutes: z.number().int().min(L.durationMin).max(L.durationMax).nullable().optional(),
  place: placeSchema.nullable().optional(),
  conductorId: z.uuid().optional(),
  shift: z.enum(TOOLBOX_TALK_SHIFTS).nullable().optional(),
  crewText: optionalText(L.crewTextMax),
  additionalTopics: z
    .array(trimmed(L.additionalTopicMin, L.additionalTopicMax))
    .max(L.additionalTopicsMax, 'tooMany')
    .optional(),
  /** Replace the topic: from the library or written freely. */
  topicId: z.uuid().optional(),
  freeTopic: freeTopicSchema.optional(),
  discussionNotes: optionalText(L.notesMax),
  questions: z.array(questionSchema).max(L.questionsMax, 'tooMany').optional(),
  /** Indexes of the key points covered. */
  coveredPoints: z.array(z.number().int().min(0).max(L.keyPointsMax)).max(L.keyPointsMax).optional(),
});
export type UpdateToolboxTalkRequest = z.input<typeof updateToolboxTalkRequestSchema>;

export const toolboxTalkRiskAssessmentsRequestSchema = z.object({
  revisionIds: z.array(z.uuid()).max(L.riskAssessmentsMax, 'tooMany'),
});

export const addAttendeesRequestSchema = z.union([
  z.object({
    loadCrew: z.object({
      employer: z.string().trim().max(120).optional(),
      jobPositionId: z.uuid().optional(),
    }),
  }),
  z.object({ workforceMemberId: z.uuid() }),
  z.object({ userId: z.uuid() }),
  z.object({
    visitor: z.object({
      name: trimmed(L.visitorNameMin, L.visitorNameMax),
      company: optionalText(L.visitorCompanyMax),
    }),
  }),
]);
export type AddAttendeesRequest = z.input<typeof addAttendeesRequestSchema>;

export const updateAttendeeRequestSchema = z.object({
  attendance: z.enum(ATTENDANCE_STATES).optional(),
  arrivedLate: z.boolean().optional(),
  note: optionalText(L.attendeeNoteMax),
});
export type UpdateAttendeeRequest = z.input<typeof updateAttendeeRequestSchema>;

export const markAttendeesRequestSchema = z.object({
  /** Every Expected attendee becomes this. */
  markExpected: z.enum(['present', 'absent']),
});

export const unableToSignRequestSchema = z.object({
  attendeeId: z.uuid(),
  reason: trimmed(L.unableReasonMin, L.unableReasonMax),
});

export const toolboxTalkTransitionRequestSchema = z.discriminatedUnion('to', [
  z.object({ to: z.literal('start'), version }),
  z.object({ to: z.literal('complete'), version }),
  z.object({ to: z.literal('cancel'), version, reason: trimmed(L.cancelReasonMin, L.cancelReasonMax) }),
]);
export type ToolboxTalkTransitionRequest = z.input<typeof toolboxTalkTransitionRequestSchema>;

export const toolboxTalkAddendumRequestSchema = z.object({
  text: trimmed(L.addendumMin, L.addendumMax),
});

export const toolboxTalkActionRequestSchema = z.object({
  title: trimmed(5, 150),
  description: optionalText(4000),
  ownerId: z.uuid(),
  dueOn: isoDate,
  priority: z.enum(ACTION_PRIORITIES).optional(),
  /** The question raised in the meeting that the action follows up (US-088). */
  questionKey: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
});
export type ToolboxTalkActionRequest = z.input<typeof toolboxTalkActionRequestSchema>;

export const TOOLBOX_TALK_FILTERS = ['today', 'in_progress', 'awaiting_signatures', 'completed_week', 'draft'] as const;
export type ToolboxTalkFilter = (typeof TOOLBOX_TALK_FILTERS)[number];

export const toolboxTalkListQuerySchema = z.object({
  filter: z.enum(TOOLBOX_TALK_FILTERS).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  topic: z.uuid().optional(),
  category: z.enum(TOOLBOX_TALK_CATEGORIES).optional(),
  place: z.uuid().optional(),
  conductor: z.uuid().optional(),
  /** Talks a workforce member attended (workforce profile, O-240). */
  attendee: z.uuid().optional(),
  mine: bool,
  /** Cancelled talks too. */
  all: bool,
  search: z.string().trim().max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});
export type ToolboxTalkListQuery = z.output<typeof toolboxTalkListQuerySchema>;

export const MY_TOOLBOX_TALK_TABS = ['to_confirm', 'attended', 'conducted'] as const;
export type MyToolboxTalkTab = (typeof MY_TOOLBOX_TALK_TABS)[number];

export const myToolboxTalksQuerySchema = z.object({
  tab: z.enum(MY_TOOLBOX_TALK_TABS).default('to_confirm'),
});

// ---- DTOs ------------------------------------------------------------------------------------

export interface ToolboxTalkPersonRefDto {
  id: string;
  name: string;
}

export interface ToolboxTalkTopicDto {
  id: string;
  title: LocalizedText;
  keyPoints: LocalizedText[];
  category: ToolboxTalkCategory;
  durationMinutes: number | null;
  status: ToolboxTalkTopicStatus;
  seeded: boolean;
  referenceFile: { fileName: string; sizeBytes: number } | null;
  talkCount: number;
  updatedAt: number;
}

export interface ToolboxTalkCountsDto {
  today: number;
  inProgress: number;
  awaitingSignatures: number;
  completedWeek: number;
  draft: number;
}

export interface ToolboxTalkSummaryDto {
  id: string;
  projectId: string;
  projectCode: string;
  number: number;
  reference: string;
  status: ToolboxTalkStatus;
  cancelled: boolean;
  topicTitle: LocalizedText;
  category: ToolboxTalkCategory | null;
  date: string;
  startsAt: number;
  durationMinutes: number | null;
  placeName: string | null;
  conductor: ToolboxTalkPersonRefDto | null;
  present: number;
  absent: number;
  expected: number;
  unsigned: number;
  paperRegister: boolean;
  completedAt: number | null;
}

export interface ToolboxTalkPageDto {
  counts: ToolboxTalkCountsDto;
  items: ToolboxTalkSummaryDto[];
  total: number;
}

export interface MyToolboxTalksPageDto {
  tab: MyToolboxTalkTab;
  counts: Record<MyToolboxTalkTab, number>;
  items: ToolboxTalkSummaryDto[];
}

export interface ToolboxTalkWarningDto {
  kind: 'not_assigned' | 'status' | 'medical_expired';
  status?: WorkforceStatus;
}

export interface ToolboxTalkSignatureDto {
  id: string;
  method: SignatureMethod;
  reason: string | null;
  signedAt: number;
  capturedBy: ToolboxTalkPersonRefDto | null;
  device: string | null;
  /** Route to the PNG, for drawn signatures. */
  imageUrl: string | null;
}

export interface ToolboxTalkAttendeeDto {
  id: string;
  kind: AttendeeKind;
  workforceMemberId: string | null;
  userId: string | null;
  name: string;
  altName: string | null;
  employeeId: string | null;
  company: string | null;
  jobPosition: string | null;
  attendance: AttendanceState;
  arrivedLate: boolean;
  note: string | null;
  warnings: ToolboxTalkWarningDto[];
  signature: ToolboxTalkSignatureDto | null;
}

export interface ToolboxTalkQuestionDto {
  key: string;
  text: string;
  state: QuestionState;
  answer: string | null;
  action: { id: string; reference: string } | null;
}

export interface ToolboxTalkRiskAssessmentDto {
  revisionId: string;
  seriesId: string;
  reference: string;
  title: string;
  highestResidual: RiskBandKey | null;
}

export interface ToolboxTalkRiskAssessmentOptionDto {
  revisionId: string;
  reference: string;
  title: string;
  highestResidual: RiskBandKey | null;
}

export interface ToolboxTalkFileDto {
  id: string;
  kind: ToolboxTalkFileKind;
  caption: string | null;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: ToolboxTalkPersonRefDto | null;
  uploadedAt: number;
}

export interface ToolboxTalkAddendumDto {
  text: string;
  by: ToolboxTalkPersonRefDto | null;
  at: number;
}

export interface ToolboxTalkActionDto {
  id: string;
  reference: string;
  status: string;
  voided: boolean;
}

export interface ToolboxTalkAccessDto {
  editor: boolean;
  conduct: boolean;
  manage: boolean;
  /** The signed-in user is a Present attendee who may confirm (US-089). */
  canConfirm: boolean;
  conductor: boolean;
  raiseAction: boolean;
}

export interface ToolboxTalkDto extends ToolboxTalkSummaryDto {
  topicId: string | null;
  topicPoints: LocalizedText[];
  coveredPoints: number[];
  areaId: string | null;
  locationId: string | null;
  workZoneId: string | null;
  shift: ToolboxTalkShift | null;
  crewText: string | null;
  additionalTopics: string[];
  discussionNotes: string | null;
  questions: ToolboxTalkQuestionDto[];
  riskAssessments: ToolboxTalkRiskAssessmentDto[];
  attendees: ToolboxTalkAttendeeDto[];
  conductorSignature: ToolboxTalkSignatureDto | null;
  files: ToolboxTalkFileDto[];
  addenda: ToolboxTalkAddendumDto[];
  actions: ToolboxTalkActionDto[];
  readiness: ToolboxTalkReadinessIssue[];
  transitions: ToolboxTalkTransition[];
  access: ToolboxTalkAccessDto;
  cancelReason: string | null;
  cancelledAt: number | null;
  completedBy: ToolboxTalkPersonRefDto | null;
  createdBy: ToolboxTalkPersonRefDto | null;
  version: number;
  timeZone: string;
}
