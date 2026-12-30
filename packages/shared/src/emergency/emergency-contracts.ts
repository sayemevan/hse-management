import { z } from 'zod';

import { normalizePhone } from '../contact/phone';
import type { PersonRefDto } from '../inspections/inspection-contracts';
import { addIsoMonths } from '../risk-assessments/risk-assessment-contracts';
import type {
  EquipmentAvailability,
  EquipmentWarning,
} from '../equipment/equipment-contracts';
import { SCENARIO_KINDS, SCENARIO_OUTLINES, type ScenarioKind } from './emergency-seeds';

/**
 * Emergency Management (Sprint 16: PLT-42, US-106 – US-110; D-77, D-78): contacts, one approved
 * response plan per project (T-147), drills and response logs whose workflows are data (T-148),
 * and a pack that can be read without a connection (T-149).
 */

export const EMERGENCY_PACK = 'project-emergency';

// ---- Fixed lists -----------------------------------------------------------------------------

export const CONTACT_GROUPS = ['external', 'team'] as const;
export type ContactGroup = (typeof CONTACT_GROUPS)[number];

/** O-296. */
export const EXTERNAL_ROLES = [
  'civil_defence',
  'ambulance',
  'police',
  'hospital',
  'utility',
  'environmental_authority',
  'other',
] as const;
export type ExternalRole = (typeof EXTERNAL_ROLES)[number];
export const TEAM_ROLES = [
  'incident_controller',
  'fire_warden',
  'first_aider',
  'rescue_team',
  'security',
  'spill_team',
  'other',
] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];
export type ContactRole = ExternalRole | TeamRole;

export const PLAN_STATUSES = ['draft', 'submitted', 'approved', 'superseded'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];
export const PLAN_LANGUAGES = ['en', 'ar'] as const;
export type PlanLanguage = (typeof PLAN_LANGUAGES)[number];
export const PLAN_TRANSITIONS = ['submit', 'return', 'withdraw', 'approve'] as const;
export type PlanTransition = (typeof PLAN_TRANSITIONS)[number];

/** O-300. */
export const DRILL_TYPES = ['fire', 'evacuation', 'medical', 'spill', 'rescue', 'other'] as const;
export type DrillType = (typeof DRILL_TYPES)[number];
/** O-301: the types the plan sets an interval for. */
export const SCHEDULED_DRILL_TYPES = ['fire', 'evacuation'] as const;
export type ScheduledDrillType = (typeof SCHEDULED_DRILL_TYPES)[number];
export const DRILL_STATUSES = ['planned', 'held', 'closed'] as const;
export type DrillStatus = (typeof DRILL_STATUSES)[number];
export const PARTICIPANT_KINDS = ['workforce', 'user', 'visitor', 'headcount'] as const;
export type ParticipantKind = (typeof PARTICIPANT_KINDS)[number];
export const ROLL_CALL_RESULTS = ['not_marked', 'took_part', 'missing', 'excused'] as const;
export type RollCallResult = (typeof ROLL_CALL_RESULTS)[number];
export const DRILL_RESULTS = ['satisfactory', 'needs_improvement', 'unsatisfactory'] as const;
export type DrillResult = (typeof DRILL_RESULTS)[number];
export const DRILL_CHECKS = ['yes', 'no', 'not_tested'] as const;
export type DrillCheck = (typeof DRILL_CHECKS)[number];

export const RESPONSE_TYPES = [
  'fire',
  'medical',
  'spill',
  'collapse',
  'rescue',
  'weather',
  'other',
] as const;
export type ResponseType = (typeof RESPONSE_TYPES)[number];
export const RESPONSE_STATUSES = ['open', 'closed'] as const;
export type ResponseStatus = (typeof RESPONSE_STATUSES)[number];
export const RESPONSE_CLOSE_KINDS = ['completed', 'started_in_error'] as const;
export type ResponseCloseKind = (typeof RESPONSE_CLOSE_KINDS)[number];
/** The first seven are one-tap buttons that need no text. */
export const RESPONSE_ENTRY_KINDS = [
  'alarm_raised',
  'service_called',
  'service_arrived',
  'evacuation_started',
  'all_accounted_for',
  'area_safe',
  'site_reopened',
  'note',
] as const;
export type ResponseEntryKind = (typeof RESPONSE_ENTRY_KINDS)[number];
export const PLAN_FOLLOWED = ['yes', 'partly', 'no', 'no_plan'] as const;
export type PlanFollowed = (typeof PLAN_FOLLOWED)[number];
export const ACCOUNTED_FOR = ['yes', 'no', 'not_needed'] as const;
export type AccountedFor = (typeof ACCOUNTED_FOR)[number];

export const EMERGENCY_OWNERS = ['plan', 'drill', 'response'] as const;
export type EmergencyOwner = (typeof EMERGENCY_OWNERS)[number];

export const EMERGENCY_LIMITS = {
  contactsMax: 30,
  nameMin: 2,
  nameMax: 120,
  roleNameMax: 80,
  hoursMax: 60,
  contactNoteMax: 200,
  scopeMax: 2000,
  alarmMin: 5,
  alarmMax: 1000,
  assemblyPointsMax: 10,
  pointNameMin: 2,
  pointNameMax: 80,
  pointDirectionsMax: 300,
  hospitalDirectionsMin: 5,
  scenariosMax: 15,
  scenarioTitleMin: 3,
  scenarioTitleMax: 80,
  stepsMax: 20,
  stepMin: 3,
  stepMax: 500,
  whoMax: 80,
  intervalMin: 1,
  intervalMax: 24,
  intervalDefault: 6,
  reviewMonthsMin: 1,
  reviewMonthsMax: 24,
  reviewMonthsDefault: 12,
  planFilesMax: 10,
  recordFilesMax: 20,
  longReasonMin: 5,
  longReasonMax: 1000,
  reasonMin: 5,
  reasonMax: 500,
  titleMin: 3,
  titleMax: 120,
  objectivesMax: 1000,
  observersMax: 5,
  drillAheadMonths: 12,
  backDays: 30,
  drillMaxHours: 24,
  participantsMax: 500,
  headcountRowsMax: 20,
  headcountMax: 1000,
  participantNoteMax: 200,
  textMax: 4000,
  improvementsMax: 20,
  improvementMin: 5,
  improvementMax: 1000,
  entriesMax: 500,
  entryMax: 1000,
  outcomeMin: 10,
  evacuatedMax: 100_000,
  /** "Written at 11:40" is shown on entries added later than this. */
  lateEntryMs: 15 * 60 * 1000,
  futureToleranceMs: 60 * 1000,
  /** O-305. */
  drillNoticeDays: 14,
  reviewNoticeDays: 30,
  refreshMs: 20_000,
} as const;

/** O-303 (Q-31). */
export const EMERGENCY_FILE_RULES = {
  maxBytes: 10 * 1024 * 1024,
  contentTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
} as const;

// ---- Numbers ---------------------------------------------------------------------------------

export function drillReference(projectCode: string, number: number): string {
  return `${projectCode}-DRL-${String(number).padStart(4, '0')}`;
}
export function responseReference(projectCode: string, number: number): string {
  return `${projectCode}-ERL-${String(number).padStart(4, '0')}`;
}

// ---- Workflows as data (T-147, T-148) ----------------------------------------------------------

export const PLAN_WORKFLOW: Record<
  PlanTransition,
  { from: PlanStatus; to: PlanStatus; actor: 'manage' | 'approve' }
> = {
  submit: { from: 'draft', to: 'submitted', actor: 'manage' },
  return: { from: 'submitted', to: 'draft', actor: 'approve' },
  withdraw: { from: 'submitted', to: 'draft', actor: 'manage' },
  approve: { from: 'submitted', to: 'approved', actor: 'approve' },
};

export const DRILL_TRANSITIONS = ['hold', 'close', 'cancel'] as const;
export type DrillTransition = (typeof DRILL_TRANSITIONS)[number];
export const DRILL_WORKFLOW: Record<
  DrillTransition,
  { from: DrillStatus; to: DrillStatus | null; actor: 'runner' | 'manage' }
> = {
  hold: { from: 'planned', to: 'held', actor: 'runner' },
  close: { from: 'held', to: 'closed', actor: 'manage' },
  /** A flag: the status stays Planned. */
  cancel: { from: 'planned', to: null, actor: 'manage' },
};

export function allowedDrillTransitions(
  status: DrillStatus,
  facts: { manage: boolean; runner: boolean; cancelled: boolean },
): DrillTransition[] {
  if (facts.cancelled) return [];
  return DRILL_TRANSITIONS.filter((name) => {
    const step = DRILL_WORKFLOW[name];
    return step.from === status && (step.actor === 'manage' ? facts.manage : facts.runner || facts.manage);
  });
}

// ---- Shared rules ----------------------------------------------------------------------------

/** One part missing before a plan, drill or response can move on; `key` names the row. */
export interface MissingPart {
  part: string;
  key?: string;
}

export interface PlanPlace {
  areaId: string | null;
  locationId: string | null;
  workZoneId: string | null;
}
export interface PlanAssemblyPoint {
  key: string;
  name: string;
  directions: string | null;
  place: PlanPlace | null;
  latitude: number | null;
  longitude: number | null;
}
export interface PlanStep {
  text: string;
  who: string | null;
}
export interface PlanScenario {
  key: string;
  kind: ScenarioKind;
  title: string;
  steps: PlanStep[];
  /** "I checked these steps for this site." */
  confirmed: boolean;
}
export interface PlanContent {
  scope: string | null;
  alarm: string;
  assemblyPoints: PlanAssemblyPoint[];
  hospital: { name: string; directions: string; phone: string | null };
  scenarios: PlanScenario[];
}

export const EMPTY_PLAN_CONTENT: PlanContent = {
  scope: null,
  alarm: '',
  assemblyPoints: [],
  hospital: { name: '', directions: '', phone: null },
  scenarios: [],
};

/** The scenario's steps are still word for word one of the seeded outlines. */
export function isUnchangedOutline(scenario: Pick<PlanScenario, 'kind' | 'steps'>): boolean {
  if (scenario.kind === 'other') return false;
  const outline = SCENARIO_OUTLINES[scenario.kind];
  return PLAN_LANGUAGES.some((language) => {
    const steps = outline[language].steps;
    return steps.length === scenario.steps.length && steps.every((s, i) => s.text === scenario.steps[i]?.text.trim());
  });
}

const E = EMERGENCY_LIMITS;
const long = (value: string | null | undefined, min: number) => (value ?? '').trim().length >= min;

/** US-107: what a plan still needs before it can be submitted or approved. */
export function planReadiness(input: {
  revision: number;
  content: PlanContent;
  changeNote: string | null;
}): MissingPart[] {
  const { content } = input;
  const issues: MissingPart[] = [];
  if (!long(content.alarm, E.alarmMin)) issues.push({ part: 'alarm' });
  if (content.assemblyPoints.length === 0) issues.push({ part: 'assembly_points' });
  for (const point of content.assemblyPoints)
    if (!long(point.name, E.pointNameMin)) issues.push({ part: 'assembly_point_name', key: point.key });
  if (!long(content.hospital.name, E.nameMin) || !long(content.hospital.directions, E.hospitalDirectionsMin))
    issues.push({ part: 'hospital' });
  if (content.scenarios.length === 0) issues.push({ part: 'scenarios' });
  for (const scenario of content.scenarios) {
    if (!long(scenario.title, E.scenarioTitleMin)) issues.push({ part: 'scenario_title', key: scenario.key });
    if (scenario.steps.length === 0 || scenario.steps.some((s) => !long(s.text, E.stepMin)))
      issues.push({ part: 'scenario_steps', key: scenario.key });
    else if (!scenario.confirmed && isUnchangedOutline(scenario))
      issues.push({ part: 'outline_unconfirmed', key: scenario.key });
  }
  if (input.revision > 0 && !long(input.changeNote, E.longReasonMin)) issues.push({ part: 'change_note' });
  return issues;
}

/** O-298. */
export function planReviewIssue(reviewOn: string, today: string): 'tooSoon' | 'tooLate' | null {
  if (reviewOn < addIsoMonths(today, E.reviewMonthsMin)) return 'tooSoon';
  return reviewOn > addIsoMonths(today, E.reviewMonthsMax) ? 'tooLate' : null;
}

/** Fire and evacuation drills need the evacuation times. */
export function drillNeedsTimes(type: DrillType, countsAsEvacuation: boolean): boolean {
  return type === 'fire' || type === 'evacuation' || countsAsEvacuation;
}

/** Whole minutes from the alarm until everyone was accounted for. */
export function evacuationMinutes(alarmAt: number | null, accountedAt: number | null): number | null {
  if (alarmAt === null || accountedAt === null || accountedAt < alarmAt) return null;
  return Math.round((accountedAt - alarmAt) / 60_000);
}

/** US-109: start ≤ alarm ≤ all accounted for ≤ ended, within 24 hours. */
export function drillTimesIssue(times: {
  heldAt: number;
  alarmAt: number | null;
  accountedAt: number | null;
  endedAt: number | null;
}): { path: 'alarmAt' | 'accountedAt' | 'endedAt'; message: 'outOfOrder' | 'tooLong' } | null {
  let last = times.heldAt;
  for (const path of ['alarmAt', 'accountedAt', 'endedAt'] as const) {
    const value = times[path];
    if (value === null) continue;
    if (value < last) return { path, message: 'outOfOrder' };
    if (value - times.heldAt > E.drillMaxHours * 3_600_000) return { path, message: 'tooLong' };
    last = value;
  }
  return null;
}

export interface ImprovementFacts {
  id: string;
  noActionReason: string | null;
  /** Raised and not voided. */
  liveActions: number;
}
/** An improvement needs an action that isn't voided, or a reason for none. */
export function improvementAnswered(improvement: ImprovementFacts): boolean {
  return improvement.liveActions > 0 || improvement.noActionReason !== null;
}

export function drillReadiness(input: {
  type: DrillType;
  countsAsEvacuation: boolean;
  alarmAt: number | null;
  accountedAt: number | null;
  endedAt: number | null;
  result: DrillResult | null;
  wentWell: string | null;
  wentBadly: string | null;
  participants: readonly { id: string; kind: ParticipantKind; result: RollCallResult; note: string | null }[];
  improvements: readonly ImprovementFacts[];
}): MissingPart[] {
  const issues: MissingPart[] = [];
  const named = input.participants.filter((p) => p.kind !== 'headcount');
  if (!named.some((p) => p.result === 'took_part' || p.result === 'missing')) issues.push({ part: 'participants' });
  if (named.some((p) => p.result === 'not_marked')) issues.push({ part: 'not_marked' });
  for (const p of named) if (p.result === 'missing' && !p.note) issues.push({ part: 'missing_note', key: p.id });
  if (drillNeedsTimes(input.type, input.countsAsEvacuation)) {
    if (input.alarmAt === null) issues.push({ part: 'alarm_at' });
    if (input.accountedAt === null) issues.push({ part: 'accounted_at' });
  }
  if (input.endedAt === null) issues.push({ part: 'ended_at' });
  if (input.result === null) issues.push({ part: 'result' });
  if (!input.wentWell && !input.wentBadly) issues.push({ part: 'findings' });
  if (input.result !== null && input.result !== 'satisfactory' && input.improvements.length === 0)
    issues.push({ part: 'improvements' });
  for (const i of input.improvements)
    if (!improvementAnswered(i)) issues.push({ part: 'improvement_answer', key: i.id });
  return issues;
}

export function responseReadiness(input: {
  endedAt: number | null;
  services: readonly ExternalRole[] | null;
  accountedFor: AccountedFor | null;
  planFollowed: PlanFollowed | null;
  planNote: string | null;
  outcome: string | null;
  safetyEventId: string | null;
  noEventReason: string | null;
  improvements: readonly ImprovementFacts[];
}): MissingPart[] {
  const issues: MissingPart[] = [];
  if (input.endedAt === null) issues.push({ part: 'ended_at' });
  if (input.services === null) issues.push({ part: 'services' });
  if (input.accountedFor === null) issues.push({ part: 'accounted_for' });
  if (input.planFollowed === null) issues.push({ part: 'plan_followed' });
  else if (input.planFollowed !== 'yes' && !input.planNote) issues.push({ part: 'plan_note' });
  if (!long(input.outcome, E.outcomeMin)) issues.push({ part: 'outcome' });
  if (!input.safetyEventId && !input.noEventReason) issues.push({ part: 'safety_event' });
  for (const i of input.improvements)
    if (!improvementAnswered(i)) issues.push({ part: 'improvement_answer', key: i.id });
  return issues;
}

/** O-301: from the last closed drill of the type, else from the plan's first approval. */
export function nextDrillDue(input: {
  intervalMonths: number;
  lastHeldOn: string | null;
  firstApprovedOn: string;
}): string {
  return addIsoMonths(input.lastHeldOn ?? input.firstApprovedOn, input.intervalMonths);
}

// ---- Requests --------------------------------------------------------------------------------

const trimmed = (min: number, max: number) => z.string().trim().min(min, 'tooShort').max(max, 'tooLong');
const optionalText = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .max(max, 'tooLong')
    .refine((value) => value === '' || value.length >= min, 'tooShort')
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();
/** Draft text: kept as typed, checked by `planReadiness` before the submit. */
const draftText = (max: number) => z.string().trim().max(max, 'tooLong');
const isoDate = z.iso.date();
const instant = z.number().int().min(0);
const version = z.number().int().min(1);
const place = z
  .object({
    areaId: z.uuid().nullable().default(null),
    locationId: z.uuid().nullable().default(null),
    workZoneId: z.uuid().nullable().default(null),
  })
  .nullable();

const FULL_PHONE = /^\+[1-9]\d{7,14}$/;
const SHORT_PHONE = /^\d{3,6}$/;
/** O-296: full international numbers; external services also have short ones (998). */
export function contactPhoneValid(value: string, group: ContactGroup): boolean {
  return FULL_PHONE.test(value) || (group === 'external' && SHORT_PHONE.test(value));
}
const phone = z.string().trim().max(40, 'tooLong').transform(normalizePhone);

export const contactRequestSchema = z
  .object({
    group: z.enum(CONTACT_GROUPS),
    role: z.enum([...new Set([...EXTERNAL_ROLES, ...TEAM_ROLES])] as [ContactRole, ...ContactRole[]]),
    roleName: optionalText(E.roleNameMax),
    userId: z.uuid().nullable().optional(),
    workforceMemberId: z.uuid().nullable().optional(),
    name: trimmed(E.nameMin, E.nameMax),
    phone,
    phoneAlt: phone.nullable().optional().transform((value) => value || null),
    hours: optionalText(E.hoursMax),
    note: optionalText(E.contactNoteMax),
    version: version.optional(),
  })
  .superRefine((value, ctx) => {
    const roles: readonly string[] = value.group === 'external' ? EXTERNAL_ROLES : TEAM_ROLES;
    if (!roles.includes(value.role)) ctx.addIssue({ code: 'custom', path: ['role'], message: 'invalid' });
    if (value.role === 'other' && (value.roleName ?? '').length < E.nameMin)
      ctx.addIssue({ code: 'custom', path: ['roleName'], message: 'required' });
    if (!contactPhoneValid(value.phone, value.group))
      ctx.addIssue({ code: 'custom', path: ['phone'], message: 'invalidPhone' });
    if (value.phoneAlt && !contactPhoneValid(value.phoneAlt, value.group))
      ctx.addIssue({ code: 'custom', path: ['phoneAlt'], message: 'invalidPhone' });
    if (value.userId && value.workforceMemberId)
      ctx.addIssue({ code: 'custom', path: ['userId'], message: 'invalid' });
    if (value.group === 'external' && (value.userId || value.workforceMemberId))
      ctx.addIssue({ code: 'custom', path: ['userId'], message: 'invalid' });
  });
export type ContactRequest = z.input<typeof contactRequestSchema>;

export const contactOrderRequestSchema = z.object({
  group: z.enum(CONTACT_GROUPS),
  ids: z.array(z.uuid()).min(1).max(E.contactsMax),
});
export const copyContactsRequestSchema = z.object({
  fromProjectId: z.uuid(),
  contactIds: z.array(z.uuid()).min(1).max(E.contactsMax),
});
export const removeContactQuerySchema = z.object({ version: z.coerce.number().int().min(1).optional() });

const key = z.string().min(1).max(40);
export const planContentSchema = z.object({
  scope: draftText(E.scopeMax).nullable().default(null).transform((value) => value || null),
  alarm: draftText(E.alarmMax).default(''),
  assemblyPoints: z
    .array(
      z
        .object({
          key,
          name: draftText(E.pointNameMax),
          directions: draftText(E.pointDirectionsMax).nullable().default(null).transform((value) => value || null),
          place: place.default(null),
          latitude: z.number().min(-90).max(90).nullable().default(null),
          longitude: z.number().min(-180).max(180).nullable().default(null),
        })
        .refine((p) => (p.latitude === null) === (p.longitude === null), { path: ['latitude'], message: 'invalid' }),
    )
    .max(E.assemblyPointsMax, 'tooMany')
    .default([]),
  hospital: z
    .object({
      name: draftText(E.nameMax).default(''),
      directions: draftText(E.pointDirectionsMax).default(''),
      phone: phone
        .nullable()
        .default(null)
        .transform((value) => value || null)
        .refine((value) => value === null || contactPhoneValid(value, 'external'), 'invalidPhone'),
    })
    .default({ name: '', directions: '', phone: null }),
  scenarios: z
    .array(
      z.object({
        key,
        kind: z.enum(SCENARIO_KINDS),
        title: draftText(E.scenarioTitleMax),
        steps: z
          .array(
            z.object({
              text: draftText(E.stepMax),
              who: draftText(E.whoMax).nullable().default(null).transform((value) => value || null),
            }),
          )
          .max(E.stepsMax, 'tooMany'),
        confirmed: z.boolean().default(false),
      }),
    )
    .max(E.scenariosMax, 'tooMany')
    .default([]),
});

const intervalMonths = z.number().int().min(E.intervalMin).max(E.intervalMax);
export const createPlanRequestSchema = z.object({ language: z.enum(PLAN_LANGUAGES).optional() });
export const savePlanRequestSchema = z.object({
  version,
  language: z.enum(PLAN_LANGUAGES),
  content: planContentSchema,
  changeNote: optionalText(E.longReasonMax),
  fireIntervalMonths: intervalMonths,
  evacuationIntervalMonths: intervalMonths,
});
export type SavePlanRequest = z.input<typeof savePlanRequestSchema>;

export const planTransitionRequestSchema = z.discriminatedUnion('transition', [
  z.object({ transition: z.literal('submit'), version }),
  z.object({ transition: z.literal('withdraw'), version }),
  z.object({ transition: z.literal('return'), version, reason: trimmed(E.longReasonMin, E.longReasonMax) }),
  z.object({ transition: z.literal('approve'), version, reviewOn: isoDate }),
]);
export type PlanTransitionRequest = z.input<typeof planTransitionRequestSchema>;
export const confirmPlanRequestSchema = z.object({
  version,
  reviewOn: isoDate,
  note: trimmed(E.longReasonMin, E.longReasonMax),
});

const drillDetails = {
  type: z.enum(DRILL_TYPES),
  title: trimmed(E.titleMin, E.titleMax),
  scenarioKey: key.nullable().optional(),
  place: place.optional(),
  assemblyPointKeys: z.array(key).max(E.assemblyPointsMax).default([]),
  coordinatorId: z.uuid().optional(),
  observerIds: z.array(z.uuid()).max(E.observersMax, 'tooMany').default([]),
  objectives: optionalText(E.objectivesMax),
};
export const createDrillRequestSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('plan'), ...drillDetails, plannedAt: instant, announced: z.boolean().default(true) }),
  z.object({ mode: z.literal('record'), ...drillDetails, heldAt: instant }),
]);
export type CreateDrillRequest = z.input<typeof createDrillRequestSchema>;

/** Planning fields while Planned; results while Held. Only the fields sent are changed. */
export const updateDrillRequestSchema = z.object({
  version,
  type: drillDetails.type.optional(),
  title: drillDetails.title.optional(),
  scenarioKey: drillDetails.scenarioKey,
  place: drillDetails.place,
  assemblyPointKeys: z.array(key).max(E.assemblyPointsMax).optional(),
  coordinatorId: z.uuid().optional(),
  observerIds: z.array(z.uuid()).max(E.observersMax, 'tooMany').optional(),
  objectives: drillDetails.objectives,
  plannedAt: instant.optional(),
  announced: z.boolean().optional(),
  heldAt: instant.optional(),
  alarmAt: instant.nullable().optional(),
  accountedAt: instant.nullable().optional(),
  endedAt: instant.nullable().optional(),
  alarmHeard: z.enum(DRILL_CHECKS).nullable().optional(),
  routesClear: z.enum(DRILL_CHECKS).nullable().optional(),
  equipmentWorked: z.enum(DRILL_CHECKS).nullable().optional(),
  countsAsEvacuation: z.boolean().optional(),
  result: z.enum(DRILL_RESULTS).nullable().optional(),
  wentWell: optionalText(E.textMax),
  wentBadly: optionalText(E.textMax),
});
export type UpdateDrillRequest = z.input<typeof updateDrillRequestSchema>;

export const drillTransitionRequestSchema = z.discriminatedUnion('transition', [
  z.object({ transition: z.literal('hold'), version, heldAt: instant }),
  z.object({ transition: z.literal('close'), version }),
  z.object({ transition: z.literal('cancel'), version, reason: trimmed(E.reasonMin, E.reasonMax) }),
]);
export type DrillTransitionRequest = z.input<typeof drillTransitionRequestSchema>;

export const addParticipantsRequestSchema = z.union([
  z.strictObject({
    loadCrew: z.object({ employer: z.string().trim().max(160).optional(), jobPositionId: z.uuid().optional() }),
  }),
  z.strictObject({ workforceMemberId: z.uuid() }),
  z.strictObject({ userId: z.uuid() }),
  z.strictObject({ visitor: z.object({ name: trimmed(E.nameMin, E.nameMax), company: optionalText(E.nameMax) }) }),
  z.strictObject({
    headcount: z.object({ name: trimmed(E.nameMin, E.nameMax), count: z.number().int().min(1).max(E.headcountMax) }),
  }),
]);
export type AddParticipantsRequest = z.input<typeof addParticipantsRequestSchema>;
export const updateParticipantRequestSchema = z.object({
  result: z.enum(ROLL_CALL_RESULTS).optional(),
  note: optionalText(E.participantNoteMax),
  count: z.number().int().min(1).max(E.headcountMax).optional(),
});
export type UpdateParticipantRequest = z.input<typeof updateParticipantRequestSchema>;

export const improvementRequestSchema = z.object({ text: trimmed(E.improvementMin, E.improvementMax) });
export const updateImprovementRequestSchema = z.object({
  text: trimmed(E.improvementMin, E.improvementMax).optional(),
  /** "No action needed"; null takes the reason back. */
  noActionReason: trimmed(E.reasonMin, E.reasonMax).nullable().optional(),
});

export const startResponseRequestSchema = z.object({
  type: z.enum(RESPONSE_TYPES),
  title: trimmed(E.titleMin, E.titleMax),
  startedAt: instant.optional(),
  place: place.optional(),
});
export type StartResponseRequest = z.input<typeof startResponseRequestSchema>;
export const updateResponseRequestSchema = z.object({
  version,
  type: z.enum(RESPONSE_TYPES).optional(),
  title: trimmed(E.titleMin, E.titleMax).optional(),
  startedAt: instant.optional(),
  place: place.optional(),
  endedAt: instant.nullable().optional(),
  /** Empty: "None came"; null: not answered. */
  services: z.array(z.enum(EXTERNAL_ROLES)).max(EXTERNAL_ROLES.length).nullable().optional(),
  evacuated: z.number().int().min(0).max(E.evacuatedMax).nullable().optional(),
  accountedFor: z.enum(ACCOUNTED_FOR).nullable().optional(),
  planFollowed: z.enum(PLAN_FOLLOWED).nullable().optional(),
  planNote: optionalText(E.longReasonMax),
  outcome: optionalText(E.textMax),
  lessons: optionalText(E.textMax),
  safetyEventId: z.uuid().nullable().optional(),
  noEventReason: optionalText(E.reasonMax, E.reasonMin),
});
export type UpdateResponseRequest = z.input<typeof updateResponseRequestSchema>;
export const responseEntryRequestSchema = z
  .object({
    /** Made on the device, so a repeated tap or retry adds one entry. */
    id: z.uuid(),
    kind: z.enum(RESPONSE_ENTRY_KINDS),
    happenedAt: instant.optional(),
    text: optionalText(E.entryMax),
    correctsId: z.uuid().optional(),
  })
  .refine((value) => value.kind !== 'note' || Boolean(value.text), { path: ['text'], message: 'required' });
export type ResponseEntryRequest = z.input<typeof responseEntryRequestSchema>;
export const responseTransitionRequestSchema = z.discriminatedUnion('kind', [
  z.object({ transition: z.literal('close'), kind: z.literal('completed'), version }),
  z.object({
    transition: z.literal('close'),
    kind: z.literal('started_in_error'),
    version,
    reason: trimmed(E.reasonMin, E.reasonMax),
  }),
]);
export type ResponseTransitionRequest = z.input<typeof responseTransitionRequestSchema>;

const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');
const paging = {
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
};
export const drillListQuerySchema = z.object({
  type: z.enum(DRILL_TYPES).optional(),
  status: z.enum(DRILL_STATUSES).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  cancelled: flag,
  ...paging,
});
export type DrillListQuery = z.output<typeof drillListQuerySchema>;
export const responseListQuerySchema = z.object({
  status: z.enum(RESPONSE_STATUSES).optional(),
  /** The logs linked to one safety event. */
  event: z.uuid().optional(),
  ...paging,
});
export type ResponseListQuery = z.output<typeof responseListQuerySchema>;
export const emergencyEquipmentQuerySchema = z.object({ category: z.uuid().optional(), attention: flag });

// ---- Responses -------------------------------------------------------------------------------

export interface EmergencyAccessDto {
  view: boolean;
  responses: boolean;
  record: boolean;
  manage: boolean;
  approve: boolean;
}

export interface ProjectContactDto {
  id: string;
  group: ContactGroup;
  role: ContactRole;
  roleName: string | null;
  name: string;
  phone: string;
  phoneAlt: string | null;
  hours: string | null;
  note: string | null;
  /** Managers only; null otherwise and for a typed name. */
  linked: 'user' | 'workforce' | null;
  /** Managers only: the linked person is no longer on this project. */
  left: boolean;
  version: number;
}

export interface EmergencyPersonOptionDto {
  kind: 'user' | 'workforce';
  id: string;
  name: string;
  detail: string | null;
  /** Only when the reader may see the number on the profile. */
  phone: string | null;
}

export interface EmergencyFileDto {
  id: string;
  name: string;
  contentType: string;
  size: number;
}

export interface PlanAssemblyPointDto extends PlanAssemblyPoint {
  placeName: string | null;
}
export interface EmergencyPlanDto {
  id: string;
  revision: number;
  status: PlanStatus;
  language: PlanLanguage;
  content: Omit<PlanContent, 'assemblyPoints'> & { assemblyPoints: PlanAssemblyPointDto[] };
  changeNote: string | null;
  fireIntervalMonths: number;
  evacuationIntervalMonths: number;
  reviewOn: string | null;
  reviewOverdue: boolean;
  createdBy: PersonRefDto | null;
  submittedBy: PersonRefDto | null;
  submittedAt: number | null;
  returnReason: string | null;
  approvedBy: PersonRefDto | null;
  approvedAt: number | null;
  selfApproved: boolean;
  supersededAt: number | null;
  files: EmergencyFileDto[];
  missing: MissingPart[];
  can: {
    edit: boolean;
    submit: boolean;
    withdraw: boolean;
    return: boolean;
    approve: boolean;
    /** Holds the approval but wrote part of this revision. */
    approveBlockedAsAuthor: boolean;
    discard: boolean;
    confirm: boolean;
  };
  version: number;
}
export interface EmergencyPlanPageDto {
  approved: EmergencyPlanDto | null;
  open: EmergencyPlanDto | null;
  earlier: { id: string; revision: number; approvedAt: number; supersededAt: number }[];
  canCreate: boolean;
}

export interface NextDrillDto {
  type: ScheduledDrillType;
  dueOn: string;
  daysLeft: number;
  lastHeldOn: string | null;
}
export interface DrillSummaryDto {
  id: string;
  reference: string;
  type: DrillType;
  title: string;
  status: DrillStatus;
  cancelled: boolean;
  announced: boolean;
  plannedAt: number | null;
  heldAt: number | null;
  result: DrillResult | null;
  evacuationMinutes: number | null;
  tookPart: number;
  missing: number;
  headcount: number;
}
export interface DrillPageDto {
  items: DrillSummaryDto[];
  total: number;
  next: NextDrillDto[];
  canPlan: boolean;
  canRecord: boolean;
}
export interface DrillParticipantDto {
  id: string;
  kind: ParticipantKind;
  name: string;
  altName: string | null;
  employeeId: string | null;
  company: string | null;
  jobPosition: string | null;
  count: number | null;
  result: RollCallResult;
  note: string | null;
}
export interface ImprovementDto {
  id: string;
  seq: number;
  text: string;
  noActionReason: string | null;
  answered: boolean;
  actions: { id: string; reference: string; status: string; voided: boolean; href: string }[];
}
export interface DrillDto extends DrillSummaryDto {
  scenario: { key: string; title: string } | null;
  assemblyPoints: { key: string; name: string }[];
  place: PlanPlace;
  placeName: string | null;
  coordinator: PersonRefDto | null;
  observers: PersonRefDto[];
  objectives: string | null;
  cancelReason: string | null;
  alarmAt: number | null;
  accountedAt: number | null;
  endedAt: number | null;
  alarmHeard: DrillCheck | null;
  routesClear: DrillCheck | null;
  equipmentWorked: DrillCheck | null;
  countsAsEvacuation: boolean;
  wentWell: string | null;
  wentBadly: string | null;
  closedAt: number | null;
  closedBy: PersonRefDto | null;
  counts: { notMarked: number; excused: number };
  /** Null for readers who see numbers, not names. */
  participants: DrillParticipantDto[] | null;
  improvements: ImprovementDto[];
  files: EmergencyFileDto[];
  incomplete: MissingPart[];
  transitions: DrillTransition[];
  can: { edit: boolean; run: boolean; raiseActions: boolean };
  version: number;
}
export interface DrillOptionsDto {
  users: PersonRefDto[];
  scenarios: { key: string; title: string }[];
  assemblyPoints: { key: string; name: string }[];
  hasPlan: boolean;
}

/** For the roll call: people to add, and what the crew can be loaded by. */
export interface DrillCrewDto {
  workers: {
    id: string;
    name: string;
    altName: string | null;
    employeeId: string | null;
    employer: string;
  }[];
  employers: string[];
  positions: { id: string; name: string }[];
}

export interface ResponseSummaryDto {
  id: string;
  reference: string;
  type: ResponseType;
  title: string;
  status: ResponseStatus;
  closeKind: ResponseCloseKind | null;
  startedAt: number;
  endedAt: number | null;
}
export interface ResponsePageDto {
  items: ResponseSummaryDto[];
  total: number;
  canStart: boolean;
}
export interface ResponseEntryDto {
  id: string;
  kind: ResponseEntryKind;
  text: string | null;
  happenedAt: number;
  writtenAt: number;
  by: PersonRefDto | null;
  correctsId: string | null;
  corrected: boolean;
}
export interface ResponseDto extends ResponseSummaryDto {
  place: PlanPlace;
  placeName: string | null;
  startedBy: PersonRefDto | null;
  services: ExternalRole[] | null;
  evacuated: number | null;
  accountedFor: AccountedFor | null;
  planFollowed: PlanFollowed | null;
  planNote: string | null;
  planRevision: number | null;
  outcome: string | null;
  lessons: string | null;
  /** `reference` and `href` only when the reader may view the event. */
  safetyEvent: { id: string; reference: string | null; title: string | null; href: string | null } | null;
  noEventReason: string | null;
  closeReason: string | null;
  closedAt: number | null;
  closedBy: PersonRefDto | null;
  entries: ResponseEntryDto[];
  improvements: ImprovementDto[];
  files: EmergencyFileDto[];
  incomplete: MissingPart[];
  can: { write: boolean; close: boolean; raiseActions: boolean };
  version: number;
}

export interface EmergencyEquipmentItemDto {
  id: string;
  code: string;
  name: string;
  category: { id: string; nameEn: string | null; nameAr: string | null };
  placeName: string | null;
  availability: EquipmentAvailability;
  warnings: EquipmentWarning[];
  lastPassedOn: string | null;
}
export interface EmergencyEquipmentCountsDto {
  items: number;
  doNotUse: number;
  overdue: number;
  noPlace: number;
}
export interface EmergencyEquipmentDto {
  groups: { areaId: string | null; areaName: string | null; items: EmergencyEquipmentItemDto[] }[];
  counts: EmergencyEquipmentCountsDto;
  categories: { id: string; nameEn: string | null; nameAr: string | null }[];
  canAdd: boolean;
}

export interface EmergencyOverviewDto {
  contacts: ProjectContactDto[];
  assemblyPoints: PlanAssemblyPointDto[];
  hospital: PlanContent['hospital'] | null;
  plan: {
    id: string;
    revision: number;
    approvedAt: number;
    reviewOn: string;
    reviewOverdue: boolean;
  } | null;
  /** Managers and approvers only. */
  openPlan: { id: string; revision: number; status: PlanStatus } | null;
  drills: { next: NextDrillDto[]; last: DrillSummaryDto | null; planned: number };
  /** Null without `projects.equipment.view`. */
  equipment: EmergencyEquipmentCountsDto | null;
  /** Null without `projects.emergency.responses.view`. */
  responses: { open: ResponseSummaryDto[]; total: number } | null;
  access: EmergencyAccessDto;
}

export interface EmergencyPackDto {
  contacts: Pick<
    ProjectContactDto,
    'id' | 'group' | 'role' | 'roleName' | 'name' | 'phone' | 'phoneAlt' | 'hours' | 'note'
  >[];
  plan: {
    revision: number;
    language: PlanLanguage;
    approvedAt: number;
    reviewOn: string;
    content: EmergencyPlanDto['content'];
  } | null;
  generatedAt: number;
}
