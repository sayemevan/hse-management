import { z } from "zod";

import { ACTION_PRIORITIES } from "../actions/action-contracts";
import {
  RISK_BAND_KEYS,
  type RiskBandKey,
  type RiskText,
} from "../risk/risk-contracts";

/**
 * Risk assessments (Sprint 12: PLT-35, US-059 – US-063; D-65, D-66). JSA, JHA and general
 * assessments share one structure: steps → hazards → controls (O-187). Every revision is its
 * own record sharing a series and a number (T-95); the workflow is data (T-96); one readiness
 * function decides what is missing on the page and the server (T-97).
 */
export const RISK_ASSESSMENT_KINDS = ["jsa", "jha", "general"] as const;
export type RiskAssessmentKind = (typeof RISK_ASSESSMENT_KINDS)[number];

/** O-184. Cancelled and Retired are flags; "Under review" a label. */
export const RISK_ASSESSMENT_STATUSES = [
  "draft",
  "submitted",
  "approved",
  "superseded",
] as const;
export type RiskAssessmentStatus = (typeof RISK_ASSESSMENT_STATUSES)[number];

/** O-190. */
export const PERSONS_AT_RISK = [
  "workers",
  "subcontractors",
  "visitors",
  "public",
  "others",
] as const;
export type PersonAtRisk = (typeof PERSONS_AT_RISK)[number];

/** O-191: the hierarchy of controls, most effective first. */
export const CONTROL_LEVELS = [
  "elimination",
  "substitution",
  "engineering",
  "administrative",
  "ppe",
] as const;
export type ControlLevel = (typeof CONTROL_LEVELS)[number];

export const CONTROL_STATUSES = ["existing", "additional"] as const;
export type ControlStatus = (typeof CONTROL_STATUSES)[number];

export const CONTROL_DUE_KINDS = ["before_work", "date"] as const;
export type ControlDueKind = (typeof CONTROL_DUE_KINDS)[number];

/** O-201. */
export const RISK_ASSESSMENT_LIMITS = {
  titleMin: 5,
  titleMax: 120,
  scopeMin: 10,
  scopeMax: 4000,
  referencesMax: 500,
  stepTitleMin: 3,
  stepTitleMax: 200,
  stepDescriptionMax: 1000,
  stepsMax: 50,
  hazardsPerStepMax: 20,
  hazardsMax: 200,
  hazardDescriptionMin: 5,
  hazardDescriptionMax: 1000,
  controlsPerHazardMax: 20,
  controlDescriptionMin: 3,
  controlDescriptionMax: 1000,
  teamMax: 15,
  roleMax: 80,
  nameMin: 2,
  nameMax: 120,
  companyMax: 120,
  changeNoteMin: 5,
  changeNoteMax: 1000,
  approvalNoteMin: 10,
  approvalNoteMax: 1000,
  reasonMin: 5,
  reasonMax: 1000,
  retireReasonMax: 500,
  captionMax: 200,
  filesMax: 20,
  hazardTypesMax: 100,
  listNameMin: 2,
  listNameMax: 80,
  /** O-193. */
  reviewMonthsDefault: 12,
  reviewMonthsMin: 1,
  reviewMonthsMax: 36,
  reviewReminderDays: 30,
} as const;

/** O-198 (Q-31 for risk assessment files). */
export const RISK_ASSESSMENT_FILE_RULES = {
  maxBytes: 10 * 1024 * 1024,
  contentTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
} as const;

// ---- Numbers (T-98, O-186) ----------------------------------------------------------------

export function riskAssessmentNumberText(
  projectCode: string,
  number: number,
): string {
  return `${projectCode}-RA-${String(number).padStart(4, "0")}`;
}

/** "RMX-02-RA-0003 Rev 1". */
export function riskAssessmentReference(
  projectCode: string,
  number: number,
  revision: number,
): string {
  return `${riskAssessmentNumberText(projectCode, number)} Rev ${String(revision)}`;
}

/** "RMX-02-RA-0003", "RA-0003", "0003" or "3" → 3. */
export function parseRiskAssessmentNumber(search: string): number | null {
  const match = /(?:RA-)?0*(\d{1,6})(?:\s+rev\s*\d+)?$/i.exec(search.trim());
  if (!match?.[1]) return null;
  const value = Number(match[1]);
  return value > 0 ? value : null;
}

// ---- Dates (O-193) -----------------------------------------------------------------------

/** Adds months to an ISO date, keeping the day where it exists (31 Jan + 1 → 28/29 Feb). */
export function addIsoMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function defaultReviewDate(approvedOn: string): string {
  return addIsoMonths(approvedOn, RISK_ASSESSMENT_LIMITS.reviewMonthsDefault);
}

/** O-193: a review date between 1 month and 3 years after the approval day. */
export function reviewDateIssue(
  approvedOn: string,
  reviewDueOn: string,
): "tooSoon" | "tooLate" | null {
  if (
    reviewDueOn <
    addIsoMonths(approvedOn, RISK_ASSESSMENT_LIMITS.reviewMonthsMin)
  )
    return "tooSoon";
  if (
    reviewDueOn >
    addIsoMonths(approvedOn, RISK_ASSESSMENT_LIMITS.reviewMonthsMax)
  )
    return "tooLate";
  return null;
}

// ---- Bands -------------------------------------------------------------------------------

export function bandRank(key: RiskBandKey | null | undefined): number {
  return key ? RISK_BAND_KEYS.indexOf(key) : -1;
}

export function highestBand(
  keys: readonly (RiskBandKey | null | undefined)[],
): RiskBandKey | null {
  let best: RiskBandKey | null = null;
  for (const key of keys) if (key && bandRank(key) > bandRank(best)) best = key;
  return best;
}

// ---- Seeds (O-189) -----------------------------------------------------------------------

export const SEED_HAZARD_TYPES: readonly {
  key: string;
  en: string;
  ar: string;
}[] = [
  { key: "fall_from_height", en: "Fall from height", ar: "السقوط من ارتفاع" },
  { key: "falling_objects", en: "Falling objects", ar: "سقوط الأجسام" },
  { key: "electrical", en: "Electrical", ar: "الكهرباء" },
  { key: "fire_explosion", en: "Fire / explosion", ar: "حريق / انفجار" },
  {
    key: "excavation_collapse",
    en: "Excavation collapse",
    ar: "انهيار الحفريات",
  },
  { key: "lifting", en: "Lifting operations", ar: "عمليات الرفع" },
  {
    key: "vehicles",
    en: "Vehicles and mobile plant",
    ar: "المركبات والمعدات المتحركة",
  },
  { key: "slips_trips", en: "Slips and trips", ar: "الانزلاق والتعثر" },
  {
    key: "hazardous_substances",
    en: "Hazardous substances",
    ar: "المواد الخطرة",
  },
  { key: "manual_handling", en: "Manual handling", ar: "المناولة اليدوية" },
  {
    key: "noise_vibration",
    en: "Noise and vibration",
    ar: "الضوضاء والاهتزاز",
  },
  { key: "heat_stress", en: "Heat stress", ar: "الإجهاد الحراري" },
  { key: "confined_space", en: "Confined space", ar: "الأماكن المحصورة" },
  { key: "moving_machinery", en: "Moving machinery", ar: "الآلات المتحركة" },
  {
    key: "environmental_release",
    en: "Environmental release",
    ar: "التسرب البيئي",
  },
];

// ---- Workflow (T-96) ---------------------------------------------------------------------

export const RISK_ASSESSMENT_TRANSITIONS = [
  "submit",
  "withdraw",
  "return",
  "approve",
  "cancel",
  "retire",
] as const;
export type RiskAssessmentTransition =
  (typeof RISK_ASSESSMENT_TRANSITIONS)[number];

export type RiskAssessmentActor =
  "editor" | "submitter" | "approver" | "owner_or_manager" | "manager";

export interface RiskAssessmentWorkflowStep {
  name: RiskAssessmentTransition;
  from: readonly RiskAssessmentStatus[];
  /** null: the status doesn't change (cancel and retire set a flag). */
  to: RiskAssessmentStatus | null;
  actor: RiskAssessmentActor;
  offline: false;
}

export const RISK_ASSESSMENT_WORKFLOW: readonly RiskAssessmentWorkflowStep[] = [
  {
    name: "submit",
    from: ["draft"],
    to: "submitted",
    actor: "editor",
    offline: false,
  },
  {
    name: "withdraw",
    from: ["submitted"],
    to: "draft",
    actor: "submitter",
    offline: false,
  },
  {
    name: "return",
    from: ["submitted"],
    to: "draft",
    actor: "approver",
    offline: false,
  },
  {
    name: "approve",
    from: ["submitted"],
    to: "approved",
    actor: "approver",
    offline: false,
  },
  {
    name: "cancel",
    from: ["draft", "submitted"],
    to: null,
    actor: "owner_or_manager",
    offline: false,
  },
  {
    name: "retire",
    from: ["approved"],
    to: null,
    actor: "manager",
    offline: false,
  },
];

export function riskAssessmentStep(
  name: RiskAssessmentTransition,
): RiskAssessmentWorkflowStep {
  const step = RISK_ASSESSMENT_WORKFLOW.find((entry) => entry.name === name);
  if (!step) throw new Error(`Unknown risk assessment transition ${name}`);
  return step;
}

export interface RiskAssessmentActorFacts {
  /** Owner, team user with `.prepare`, or `.manage`. */
  editor: boolean;
  owner: boolean;
  /** The user who submitted the current submission. */
  submitter: boolean;
  /** `.approve` and not excluded (O-192), or the company-wide fallback. */
  approver: boolean;
  manage: boolean;
  reviewStarted: boolean;
  cancelled: boolean;
  retired: boolean;
  /** Another revision of the series is open (retire is refused). */
  openRevision: boolean;
}

export function riskAssessmentActorMayMove(
  step: RiskAssessmentWorkflowStep,
  facts: RiskAssessmentActorFacts,
  status: RiskAssessmentStatus,
): boolean {
  if (facts.cancelled || facts.retired) return false;
  switch (step.actor) {
    case "editor":
      return facts.editor;
    case "submitter":
      return (facts.submitter || facts.manage) && !facts.reviewStarted;
    case "approver":
      return facts.approver;
    case "owner_or_manager":
      return facts.manage || (facts.owner && status === "draft");
    case "manager":
      return facts.manage && !facts.openRevision;
  }
}

export function allowedRiskAssessmentTransitions(
  status: RiskAssessmentStatus,
  facts: RiskAssessmentActorFacts,
): RiskAssessmentTransition[] {
  return RISK_ASSESSMENT_WORKFLOW.filter(
    (step) =>
      step.from.includes(status) &&
      riskAssessmentActorMayMove(step, facts, status),
  ).map((step) => step.name);
}

export function isRiskAssessmentOpen(status: RiskAssessmentStatus): boolean {
  return status === "draft" || status === "submitted";
}

// ---- Readiness (T-97) --------------------------------------------------------------------

export interface RatingLevels {
  likelihood: number;
  consequence: number;
}

/** The shape readiness needs; both the request and the DTO fit it. */
export interface RiskReadinessWorksheet {
  steps: readonly {
    id: string;
    hazards: readonly {
      id: string;
      initial?: RatingLevels | null;
      residual?: RatingLevels | null;
      controls: readonly {
        id: string;
        status: ControlStatus;
        responsibleUserId?: string | null;
        responsibleName?: string | null;
      }[];
    }[];
  }[];
}

export const RISK_READINESS_CODES = [
  "no_steps",
  "step_without_hazards",
  "hazard_without_initial",
  "hazard_without_controls",
  "hazard_without_residual",
  "residual_above_initial",
  "additional_without_responsible",
] as const;
export type RiskReadinessCode = (typeof RISK_READINESS_CODES)[number];

export interface RiskReadinessIssue {
  code: RiskReadinessCode;
  stepId?: string;
  hazardId?: string;
  controlId?: string;
}

const scoreOf = (levels: RatingLevels | null | undefined): number | null =>
  levels ? levels.likelihood * levels.consequence : null;

/** T-97: what is missing before submit (empty = ready). */
export function riskAssessmentReadiness(
  worksheet: RiskReadinessWorksheet,
): RiskReadinessIssue[] {
  const issues: RiskReadinessIssue[] = [];
  if (worksheet.steps.length === 0) issues.push({ code: "no_steps" });
  for (const step of worksheet.steps) {
    if (step.hazards.length === 0)
      issues.push({ code: "step_without_hazards", stepId: step.id });
    for (const hazard of step.hazards) {
      const at = { stepId: step.id, hazardId: hazard.id };
      const initial = scoreOf(hazard.initial);
      const residual = scoreOf(hazard.residual);
      if (initial === null)
        issues.push({ code: "hazard_without_initial", ...at });
      if (hazard.controls.length === 0)
        issues.push({ code: "hazard_without_controls", ...at });
      if (residual === null)
        issues.push({ code: "hazard_without_residual", ...at });
      if (initial !== null && residual !== null && residual > initial)
        issues.push({ code: "residual_above_initial", ...at });
      for (const control of hazard.controls) {
        if (
          control.status === "additional" &&
          !control.responsibleUserId &&
          !control.responsibleName?.trim()
        )
          issues.push({
            code: "additional_without_responsible",
            ...at,
            controlId: control.id,
          });
      }
    }
  }
  return issues;
}

/** O-191 hint: High or Critical initial risk controlled only by administrative measures and PPE. */
export function onlyLowerOrderControls(
  initialBand: RiskBandKey | null | undefined,
  controls: readonly { level: ControlLevel }[],
): boolean {
  return (
    (initialBand === "high" || initialBand === "critical") &&
    controls.length > 0 &&
    controls.every((c) => c.level === "administrative" || c.level === "ppe")
  );
}

// ---- Requests ----------------------------------------------------------------------------

const L = RISK_ASSESSMENT_LIMITS;
const trimmed = (min: number, max: number) =>
  z.string().trim().min(min, "tooShort").max(max, "tooLong");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, "tooLong")
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "invalidDate");
const placeSelectionSchema = z
  .object({
    areaId: z.uuid().nullable().optional(),
    locationId: z.uuid().nullable().optional(),
    workZoneId: z.uuid().nullable().optional(),
  })
  .nullable()
  .optional();
const bool = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");

const headerFields = {
  kind: z.enum(RISK_ASSESSMENT_KINDS),
  title: trimmed(L.titleMin, L.titleMax),
  scope: trimmed(L.scopeMin, L.scopeMax),
  place: placeSelectionSchema,
  workStartOn: isoDate.nullable().optional(),
  workEndOn: isoDate.nullable().optional(),
  references: optionalText(L.referencesMax),
};

const datesInOrder = (
  value: { workStartOn?: string | null; workEndOn?: string | null },
  ctx: z.RefinementCtx,
) => {
  if (
    value.workStartOn &&
    value.workEndOn &&
    value.workEndOn < value.workStartOn
  )
    ctx.addIssue({
      code: "custom",
      path: ["workEndOn"],
      message: "beforeStart",
    });
};

/** US-059: a new assessment, or a copy of an approved one (O-194). */
export const createRiskAssessmentRequestSchema = z.union([
  z.object(headerFields).superRefine(datesInOrder),
  z.object({
    copyFrom: z.uuid(),
    title: trimmed(L.titleMin, L.titleMax).optional(),
  }),
]);
export type CreateRiskAssessmentRequest = z.input<
  typeof createRiskAssessmentRequestSchema
>;

export const updateRiskAssessmentRequestSchema = z
  .object({
    kind: headerFields.kind.optional(),
    title: headerFields.title.optional(),
    scope: headerFields.scope.optional(),
    place: placeSelectionSchema,
    workStartOn: headerFields.workStartOn,
    workEndOn: headerFields.workEndOn,
    references: headerFields.references,
    version: z.number().int().min(1),
  })
  .superRefine(datesInOrder);
export type UpdateRiskAssessmentRequest = z.input<
  typeof updateRiskAssessmentRequestSchema
>;

export const riskTeamMemberSchema = z
  .object({
    id: z.uuid().optional(),
    userId: z.uuid().nullable().optional(),
    workforceMemberId: z.uuid().nullable().optional(),
    name: optionalText(L.nameMax),
    company: optionalText(L.companyMax),
    role: optionalText(L.roleMax),
  })
  .superRefine((value, ctx) => {
    const links = [value.userId, value.workforceMemberId].filter(
      Boolean,
    ).length;
    if (links > 1)
      ctx.addIssue({ code: "custom", path: ["userId"], message: "oneOnly" });
    if (links === 0 && (!value.name || value.name.length < L.nameMin))
      ctx.addIssue({ code: "custom", path: ["name"], message: "required" });
  });
export type RiskTeamMemberInput = z.input<typeof riskTeamMemberSchema>;

export const riskTeamRequestSchema = z.object({
  members: z.array(riskTeamMemberSchema).max(L.teamMax, "tooMany"),
  version: z.number().int().min(1),
});
export type RiskTeamRequest = z.input<typeof riskTeamRequestSchema>;

const levelsSchema = z
  .object({
    likelihood: z.number().int().min(1).max(5),
    consequence: z.number().int().min(1).max(5),
  })
  .nullable()
  .optional();

export const worksheetControlSchema = z
  .object({
    id: z.uuid(),
    level: z.enum(CONTROL_LEVELS),
    description: trimmed(L.controlDescriptionMin, L.controlDescriptionMax),
    status: z.enum(CONTROL_STATUSES),
    responsibleUserId: z.uuid().nullable().optional(),
    responsibleName: optionalText(L.nameMax),
    dueKind: z.enum(CONTROL_DUE_KINDS).nullable().optional(),
    dueOn: isoDate.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.dueKind === "date" && !value.dueOn)
      ctx.addIssue({ code: "custom", path: ["dueOn"], message: "required" });
  });

export const worksheetHazardSchema = z.object({
  id: z.uuid(),
  hazardTypeId: z.uuid(),
  description: trimmed(L.hazardDescriptionMin, L.hazardDescriptionMax),
  personsAtRisk: z
    .array(z.enum(PERSONS_AT_RISK))
    .min(1, "required")
    .max(PERSONS_AT_RISK.length),
  initial: levelsSchema,
  residual: levelsSchema,
  controls: z
    .array(worksheetControlSchema)
    .max(L.controlsPerHazardMax, "tooMany"),
});

export const worksheetStepSchema = z.object({
  id: z.uuid(),
  title: trimmed(L.stepTitleMin, L.stepTitleMax),
  description: optionalText(L.stepDescriptionMax),
  hazards: z.array(worksheetHazardSchema).max(L.hazardsPerStepMax, "tooMany"),
});

/** T-99: the whole worksheet in one request. */
export const worksheetRequestSchema = z.object({
  steps: z.array(worksheetStepSchema).max(L.stepsMax, "tooMany"),
  version: z.number().int().min(1),
});
export type WorksheetRequest = z.input<typeof worksheetRequestSchema>;
export type WorksheetStepInput = z.input<typeof worksheetStepSchema>;
export type WorksheetHazardInput = z.input<typeof worksheetHazardSchema>;
export type WorksheetControlInput = z.input<typeof worksheetControlSchema>;

export const versionRequestSchema = z.object({
  version: z.number().int().min(1),
});

export const riskAssessmentTransitionRequestSchema = z.discriminatedUnion(
  "to",
  [
    z.object({
      to: z.literal("submit"),
      version: z.number().int().min(1),
      changeNote: optionalText(L.changeNoteMax),
    }),
    z.object({ to: z.literal("withdraw") }),
    z.object({
      to: z.literal("return"),
      reason: trimmed(L.reasonMin, L.reasonMax),
    }),
    z.object({
      to: z.literal("approve"),
      version: z.number().int().min(1),
      reviewDueOn: isoDate,
      note: optionalText(L.approvalNoteMax),
    }),
    z.object({
      to: z.literal("cancel"),
      reason: trimmed(L.reasonMin, L.reasonMax),
    }),
    z.object({
      to: z.literal("retire"),
      reason: trimmed(L.reasonMin, L.retireReasonMax),
    }),
  ],
);
export type RiskAssessmentTransitionRequest = z.input<
  typeof riskAssessmentTransitionRequestSchema
>;

export const reviewDateRequestSchema = z.object({
  reviewDueOn: isoDate,
  reason: trimmed(L.reasonMin, L.reasonMax),
});
export type ReviewDateRequest = z.input<typeof reviewDateRequestSchema>;

export const transferOwnerRequestSchema = z.object({
  ownerId: z.uuid(),
  reason: trimmed(L.reasonMin, L.reasonMax),
});
export type TransferOwnerRequest = z.input<typeof transferOwnerRequestSchema>;

export const controlActionRequestSchema = z.object({
  title: trimmed(5, 150),
  description: optionalText(4000),
  ownerId: z.uuid(),
  dueOn: isoDate,
  priority: z.enum(ACTION_PRIORITIES).optional(),
});
export type ControlActionRequest = z.input<typeof controlActionRequestSchema>;

export const hazardTypeRequestSchema = z
  .object({
    nameEn: optionalText(L.listNameMax),
    nameAr: optionalText(L.listNameMax),
  })
  .superRefine((value, ctx) => {
    const names = [value.nameEn, value.nameAr].filter((n): n is string =>
      Boolean(n),
    );
    if (names.length === 0)
      ctx.addIssue({ code: "custom", path: ["nameEn"], message: "required" });
    if (names.some((n) => n.length < L.listNameMin))
      ctx.addIssue({ code: "custom", path: ["nameEn"], message: "tooShort" });
  });
export type HazardTypeRequest = z.input<typeof hazardTypeRequestSchema>;

export const RISK_ASSESSMENT_FILTERS = [
  "draft",
  "awaiting_approval",
  "approved",
  "review_overdue",
  "high_residual",
] as const;
export type RiskAssessmentFilter = (typeof RISK_ASSESSMENT_FILTERS)[number];

export const riskAssessmentListQuerySchema = z.object({
  filter: z.enum(RISK_ASSESSMENT_FILTERS).optional(),
  kind: z.enum(RISK_ASSESSMENT_KINDS).optional(),
  band: z.enum(RISK_BAND_KEYS).optional(),
  /** US-080: approval date, days in the company time zone. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  place: z.uuid().optional(),
  /** Cancelled, retired and superseded revisions too. */
  all: bool,
  search: z.string().trim().max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type RiskAssessmentListQuery = z.output<
  typeof riskAssessmentListQuerySchema
>;

export const MY_RISK_ASSESSMENT_TABS = [
  "mine",
  "to_approve",
  "review_due",
] as const;
export type MyRiskAssessmentTab = (typeof MY_RISK_ASSESSMENT_TABS)[number];

export const myRiskAssessmentsQuerySchema = z.object({
  tab: z.enum(MY_RISK_ASSESSMENT_TABS).default("mine"),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type MyRiskAssessmentsQuery = z.output<
  typeof myRiskAssessmentsQuerySchema
>;

export const copySourcesQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  kind: z.enum(RISK_ASSESSMENT_KINDS).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type CopySourcesQuery = z.output<typeof copySourcesQuerySchema>;

// ---- Responses ---------------------------------------------------------------------------

export interface RiskPersonRefDto {
  id: string;
  name: string;
}

export interface HazardTypeDto {
  id: string;
  nameEn: string | null;
  nameAr: string | null;
  active: boolean;
  position: number;
  inUse: boolean;
}

export interface HazardTypeListDto {
  items: HazardTypeDto[];
  canManage: boolean;
}

/** A rating as stored (T-87): never changes with the matrix. */
export interface RiskAssessmentRatingDto {
  likelihood: number;
  consequence: number;
  score: number;
  bandKey: RiskBandKey;
  bandLabel: RiskText;
}

export interface ControlActionDto {
  id: string;
  reference: string;
  status: string;
  voided: boolean;
  /** The action was raised on an earlier revision of this control. */
  earlier: boolean;
}

export interface WorksheetControlDto {
  id: string;
  level: ControlLevel;
  description: string;
  status: ControlStatus;
  responsibleUserId: string | null;
  responsibleName: string | null;
  responsibleDisplay: string | null;
  dueKind: ControlDueKind | null;
  dueOn: string | null;
  actions: ControlActionDto[];
}

export interface WorksheetHazardDto {
  id: string;
  hazardTypeId: string;
  hazardTypeEn: string | null;
  hazardTypeAr: string | null;
  description: string;
  personsAtRisk: PersonAtRisk[];
  initial: RiskAssessmentRatingDto | null;
  residual: RiskAssessmentRatingDto | null;
  controls: WorksheetControlDto[];
}

export interface WorksheetStepDto {
  id: string;
  title: string;
  description: string | null;
  hazards: WorksheetHazardDto[];
}

export interface RiskTeamMemberDto {
  id: string;
  userId: string | null;
  workforceMemberId: string | null;
  name: string;
  company: string | null;
  role: string | null;
}

export interface RiskAssessmentFileDto {
  id: string;
  fileId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: RiskPersonRefDto | null;
  uploadedAt: number;
  canRemove: boolean;
}

export interface RiskAssessmentSummaryDto {
  id: string;
  seriesId: string;
  projectId: string;
  projectCode: string;
  number: number;
  revision: number;
  reference: string;
  kind: RiskAssessmentKind;
  title: string;
  status: RiskAssessmentStatus;
  underReview: boolean;
  cancelled: boolean;
  retired: boolean;
  owner: RiskPersonRefDto | null;
  placeName: string | null;
  highestInitial: RiskBandKey | null;
  highestResidual: RiskBandKey | null;
  reviewDueOn: string | null;
  reviewOverdueDays: number;
  /** The open revision of this series, when this card shows the approved one. */
  openRevision: number | null;
  approvedAt: number | null;
  updatedAt: number;
  version: number;
}

export interface RiskAssessmentAccessDto {
  owner: boolean;
  team: boolean;
  editor: boolean;
  prepare: boolean;
  approve: boolean;
  manage: boolean;
  /** May approve or return now (not excluded, O-192). */
  approver: boolean;
  /** Approving now would be recorded as self-approved. */
  selfApproval: boolean;
}

export interface RiskAssessmentDto extends RiskAssessmentSummaryDto {
  scope: string;
  references: string | null;
  areaId: string | null;
  locationId: string | null;
  workZoneId: string | null;
  workStartOn: string | null;
  workEndOn: string | null;
  matrixVersion: number;
  currentMatrixVersion: number;
  matrixSize: number;
  team: RiskTeamMemberDto[];
  files: RiskAssessmentFileDto[];
  steps: WorksheetStepDto[];
  readiness: RiskReadinessIssue[];
  changeNote: string | null;
  copiedFrom: string | null;
  submittedAt: number | null;
  submittedBy: RiskPersonRefDto | null;
  reviewStartedBy: RiskPersonRefDto | null;
  returnedAt: number | null;
  returnedBy: RiskPersonRefDto | null;
  returnReason: string | null;
  approvedBy: RiskPersonRefDto | null;
  approvalNote: string | null;
  selfApproved: boolean;
  cancelReason: string | null;
  retireReason: string | null;
  supersededAt: number | null;
  createdAt: number;
  access: RiskAssessmentAccessDto;
  transitions: RiskAssessmentTransition[];
  canEdit: boolean;
  canRevise: boolean;
  canRaiseActions: boolean;
  canChangeReviewDate: boolean;
  canTransferOwner: boolean;
  canComment: boolean;
}

export interface RiskAssessmentCountsDto {
  draft: number;
  awaitingApproval: number;
  approved: number;
  reviewOverdue: number;
  highResidual: number;
}

export interface RiskAssessmentPageDto {
  items: RiskAssessmentSummaryDto[];
  total: number;
  counts: RiskAssessmentCountsDto;
  canPrepare: boolean;
}

export interface MyRiskAssessmentsPageDto {
  items: RiskAssessmentSummaryDto[];
  total: number;
  counts: Record<MyRiskAssessmentTab, number>;
}

export interface RiskAssessmentRevisionDto {
  id: string;
  revision: number;
  status: RiskAssessmentStatus;
  cancelled: boolean;
  retired: boolean;
  changeNote: string | null;
  createdAt: number;
  approvedAt: number | null;
  approvedBy: RiskPersonRefDto | null;
  owner: RiskPersonRefDto | null;
}

export type CompareChange = "added" | "changed" | "removed";

export interface CompareRowDto {
  kind: "step" | "hazard" | "control";
  change: CompareChange;
  /** "Step 2", "Step 2 · Hazard 1", "Step 2 · Hazard 1 · Control 3" in the newer revision. */
  path: string;
  text: string;
}

export interface RiskAssessmentCompareDto {
  from: number;
  to: number;
  rows: CompareRowDto[];
}

export interface CopySourceDto {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  reference: string;
  title: string;
  kind: RiskAssessmentKind;
  status: RiskAssessmentStatus;
  highestResidual: RiskBandKey | null;
}
