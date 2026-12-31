import { z } from "zod";

import { PROJECT_ROLES } from "../access/permissions";
import { ACTION_PRIORITIES } from "../actions/action-contracts";
import type { LocalizedText } from "../inspections/inspection-contracts";
import type { RiskBandKey } from "../risk/risk-contracts";

/**
 * Permit to Work engine (Sprint 13: PLT-36, US-047 – US-052; D-68, D-69). One engine for every
 * permit type, driven by company templates whose published versions never change (T-104). A
 * permit pins one version; its workflow is data (T-105); approvals are records (T-106); expiry
 * is a stored status that is never shown late (T-107); one readiness function decides what is
 * missing at each stage on the page and the server (T-108).
 */

// ---- Fixed lists (O-207, O-209, O-210) -------------------------------------------------------

export const PERMIT_CATEGORIES = [
  "hot_work",
  "work_at_height",
  "confined_space",
  "excavation",
  "electrical",
  "lifting",
  "radiation",
  "pressure_testing",
  "chemical",
  "road_closure",
  "general",
] as const;
export type PermitCategory = (typeof PERMIT_CATEGORIES)[number];

/** D-12, O-207. Cancelled, Rejected and Suspended are flags; "Under review" a label. */
export const PERMIT_STATUSES = [
  "draft",
  "pending",
  "approved",
  "active",
  "closed",
  "expired",
] as const;
export type PermitStatus = (typeof PERMIT_STATUSES)[number];

export const PERMIT_RISK_ASSESSMENT_MODES = [
  "required",
  "optional",
  "not_used",
] as const;
export type PermitRiskAssessmentMode =
  (typeof PERMIT_RISK_ASSESSMENT_MODES)[number];

export const PERMIT_FIELD_KINDS = [
  "text",
  "long_text",
  "number",
  "datetime",
  "yes_no",
  "choice",
] as const;
export type PermitFieldKind = (typeof PERMIT_FIELD_KINDS)[number];

export const PERMIT_CHECK_KINDS = ["confirm", "reading", "note"] as const;
export type PermitCheckKind = (typeof PERMIT_CHECK_KINDS)[number];

export const PERMIT_STAGES = ["request", "activation", "closure"] as const;
export type PermitStage = (typeof PERMIT_STAGES)[number];

/** When checks are answered: request (editable in Draft), activation, each resume and extension, closure. */
export const PERMIT_OCCASION_KINDS = [
  "request",
  "activation",
  "resume",
  "extension",
  "closure",
] as const;
export type PermitOccasionKind = (typeof PERMIT_OCCASION_KINDS)[number];

export const PERMIT_CONFIRM_ANSWERS = ["yes", "no", "na"] as const;
export type PermitConfirmAnswer = (typeof PERMIT_CONFIRM_ANSWERS)[number];

/** O-213: roles a template step may name (the project roles plus two company-wide ones). */
export const PERMIT_APPROVER_ROLES = [
  "company_administrator",
  "hse_director",
  ...PROJECT_ROLES,
] as const;
export type PermitApproverRole = (typeof PERMIT_APPROVER_ROLES)[number];

export const PERMIT_APPROVAL_DECISIONS = [
  "approved",
  "changes_requested",
  "rejected",
] as const;
export type PermitApprovalDecision = (typeof PERMIT_APPROVAL_DECISIONS)[number];

export const PERMIT_TEMPLATE_STATUSES = ["active", "retired"] as const;
export type PermitTemplateStatus = (typeof PERMIT_TEMPLATE_STATUSES)[number];

export const PERMIT_VERSION_STATES = [
  "draft",
  "published",
  "superseded",
] as const;
export type PermitVersionState = (typeof PERMIT_VERSION_STATES)[number];

// ---- Limits (O-228, O-225, O-232) -------------------------------------------------------------

export const PERMIT_LIMITS = {
  templatesMax: 50,
  templateNameMin: 3,
  templateNameMax: 80,
  templateDescriptionMax: 500,
  changeNoteMax: 500,
  fieldsMax: 15,
  fieldLabelMax: 120,
  fieldHelpMax: 300,
  unitMax: 20,
  choiceOptionsMin: 2,
  choiceOptionsMax: 10,
  choiceOptionMax: 80,
  sectionsPerStageMax: 6,
  itemsPerStageMax: 40,
  sectionTitleMax: 120,
  itemTextMin: 3,
  itemTextMax: 300,
  decimalsMax: 2,
  slotsMax: 10,
  slotNameMax: 80,
  stepsMin: 1,
  stepsMax: 5,
  stepNameMax: 80,
  maxHoursMin: 1,
  maxHoursMax: 168,
  maxHoursDefault: 12,
  maxExtensionsMax: 5,
  maxExtensionsDefault: 1,
  noticeMinutesMin: 15,
  noticeMinutesMax: 240,
  noticeMinutesDefault: 60,
  descriptionMin: 10,
  descriptionMax: 2000,
  contractorMax: 120,
  equipmentMax: 500,
  crewMax: 30,
  nameMin: 2,
  nameMax: 120,
  companyMax: 120,
  linksMax: 5,
  textValueMax: 500,
  longTextValueMax: 2000,
  numberAbsMax: 1_000_000,
  noteMax: 1000,
  readingAbsMax: 1_000_000,
  reasonMin: 5,
  reasonMax: 1000,
  shortReasonMax: 500,
  commentMax: 1000,
  conditionsMax: 5,
  conditionMin: 3,
  conditionMax: 300,
  filesMax: 20,
  /** O-211: a request may start at most 30 days ahead … */
  startAheadDaysMax: 30,
  /** … and, while Draft, at most an hour in the past. */
  startPastMinutesMax: 60,
  /** O-216: activation may happen from 15 minutes before the start. */
  activationEarlyMinutes: 15,
  /** O-230: "Expiring within 2 hours"; the default view keeps closed permits for 7 days. */
  expiringWindowMinutes: 120,
  recentDays: 7,
} as const;

/** O-225 (Q-31 for permit files). */
export const PERMIT_FILE_RULES = {
  maxBytes: 10 * 1024 * 1024,
  contentTypes: ["image/jpeg", "image/png", "image/webp", "application/pdf"],
} as const;

/** The attachment area that isn't one of the template's slots. */
export const PERMIT_OTHER_SLOT = "other";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

// ---- Numbers (T-109, O-208) ------------------------------------------------------------------

/** "RMX-02-PTW-0014". */
export function permitReference(projectCode: string, number: number): string {
  return `${projectCode}-PTW-${String(number).padStart(4, "0")}`;
}

/** "RMX-02-PTW-0014", "PTW-0014", "0014" or "14" → 14. */
export function parsePermitNumber(search: string): number | null {
  const match = /(?:PTW-)?0*(\d{1,6})$/i.exec(search.trim());
  if (!match?.[1]) return null;
  const value = Number(match[1]);
  return value > 0 ? value : null;
}

// ---- Template content (T-104, O-209) ---------------------------------------------------------

export interface PermitText {
  en: string;
  ar: string;
}

export interface PermitFieldDef {
  key: string;
  label: PermitText;
  kind: PermitFieldKind;
  required: boolean;
  unit?: string | null;
  help?: PermitText | null;
  options?: { key: string; label: PermitText }[];
}

export interface PermitCheckItemDef {
  key: string;
  text: PermitText;
  kind: PermitCheckKind;
  /** confirm: "No" fails the check (default on). */
  mustBeYes?: boolean;
  /** confirm: N/A is a valid answer. */
  naAllowed?: boolean;
  /** reading. */
  unit?: string | null;
  min?: number | null;
  max?: number | null;
  decimals?: number;
  /** note: an answer is required. */
  required?: boolean;
  /** Activation stage: answered again on extension and resume (O-209, O-217). */
  recheck?: boolean;
}

export interface PermitCheckSectionDef {
  key: string;
  title: PermitText;
  items: PermitCheckItemDef[];
}

export interface PermitSlotDef {
  key: string;
  name: PermitText;
  required: boolean;
}

export interface PermitStepDef {
  key: string;
  name: PermitText;
  roles: PermitApproverRole[];
}

export interface PermitValidity {
  maxHours: number;
  maxExtensions: number;
  noticeMinutes: number;
}

export interface PermitTemplateContent {
  riskAssessment: PermitRiskAssessmentMode;
  fields: PermitFieldDef[];
  stages: Record<PermitStage, PermitCheckSectionDef[]>;
  slots: PermitSlotDef[];
  steps: PermitStepDef[];
  validity: PermitValidity;
}

export function emptyPermitTemplateContent(): PermitTemplateContent {
  return {
    riskAssessment: "optional",
    fields: [],
    stages: { request: [], activation: [], closure: [] },
    slots: [],
    steps: [],
    validity: {
      maxHours: PERMIT_LIMITS.maxHoursDefault,
      maxExtensions: PERMIT_LIMITS.maxExtensionsDefault,
      noticeMinutes: PERMIT_LIMITS.noticeMinutesDefault,
    },
  };
}

/** The text in the reader's language, else the other one. */
export function permitText(
  text: PermitText | LocalizedText | null | undefined,
  language: string,
): string {
  if (!text) return "";
  const arabic = language.startsWith("ar");
  const first = arabic ? text.ar : text.en;
  const other = arabic ? text.en : text.ar;
  return (first ?? "").trim() || (other ?? "").trim();
}

export function stageItems(
  content: PermitTemplateContent,
  stage: PermitStage,
): PermitCheckItemDef[] {
  return content.stages[stage].flatMap((section) => section.items);
}

export function recheckItems(
  content: PermitTemplateContent,
): PermitCheckItemDef[] {
  return stageItems(content, "activation").filter(
    (item) => item.recheck === true,
  );
}

const L = PERMIT_LIMITS;
const key = z.string().trim().min(1).max(64);
/** Drafts may leave a language empty; publish checks both (permitTemplateIssues). */
const draftText = (max: number) =>
  z.object({
    en: z.string().trim().max(max, "tooLong"),
    ar: z.string().trim().max(max, "tooLong"),
  });

const fieldSchema = z.object({
  key,
  label: draftText(L.fieldLabelMax),
  kind: z.enum(PERMIT_FIELD_KINDS),
  required: z.boolean(),
  unit: z.string().trim().max(L.unitMax).nullable().optional(),
  help: draftText(L.fieldHelpMax).nullable().optional(),
  options: z
    .array(z.object({ key, label: draftText(L.choiceOptionMax) }))
    .max(L.choiceOptionsMax, "tooMany")
    .optional(),
});

const itemSchema = z.object({
  key,
  text: draftText(L.itemTextMax),
  kind: z.enum(PERMIT_CHECK_KINDS),
  mustBeYes: z.boolean().optional(),
  naAllowed: z.boolean().optional(),
  unit: z.string().trim().max(L.unitMax).nullable().optional(),
  min: z
    .number()
    .min(-L.readingAbsMax)
    .max(L.readingAbsMax)
    .nullable()
    .optional(),
  max: z
    .number()
    .min(-L.readingAbsMax)
    .max(L.readingAbsMax)
    .nullable()
    .optional(),
  decimals: z.number().int().min(0).max(L.decimalsMax).optional(),
  required: z.boolean().optional(),
  recheck: z.boolean().optional(),
});

const sectionSchema = z.object({
  key,
  title: draftText(L.sectionTitleMax),
  items: z.array(itemSchema).max(L.itemsPerStageMax, "tooMany"),
});

const stageSchema = z
  .array(sectionSchema)
  .max(L.sectionsPerStageMax, "tooMany");

/** The one schema for template content (T-104): the editor and the server. */
export const permitTemplateContentSchema = z.object({
  riskAssessment: z.enum(PERMIT_RISK_ASSESSMENT_MODES),
  fields: z.array(fieldSchema).max(L.fieldsMax, "tooMany"),
  stages: z.object({
    request: stageSchema,
    activation: stageSchema,
    closure: stageSchema,
  }),
  slots: z
    .array(
      z.object({ key, name: draftText(L.slotNameMax), required: z.boolean() }),
    )
    .max(L.slotsMax, "tooMany"),
  steps: z
    .array(
      z.object({
        key,
        name: draftText(L.stepNameMax),
        roles: z
          .array(z.enum(PERMIT_APPROVER_ROLES))
          .max(PERMIT_APPROVER_ROLES.length),
      }),
    )
    .max(L.stepsMax, "tooMany"),
  validity: z.object({
    maxHours: z.number().int().min(L.maxHoursMin).max(L.maxHoursMax),
    maxExtensions: z.number().int().min(0).max(L.maxExtensionsMax),
    noticeMinutes: z
      .number()
      .int()
      .min(L.noticeMinutesMin)
      .max(L.noticeMinutesMax),
  }),
});

export interface PermitTemplateIssue {
  path: string;
  message: string;
}

/** O-232: what stops a draft from being published (empty = publishable). */
export function permitTemplateIssues(
  content: PermitTemplateContent,
): PermitTemplateIssue[] {
  const issues: PermitTemplateIssue[] = [];
  const text = (
    value: PermitText | null | undefined,
    path: string,
    min = 1,
  ) => {
    if (!value || value.en.trim().length < min)
      issues.push({ path: `${path}.en`, message: "required" });
    if (!value || value.ar.trim().length < min)
      issues.push({ path: `${path}.ar`, message: "required" });
  };
  const keys = new Set<string>();
  const unique = (value: string, path: string) => {
    if (keys.has(value)) issues.push({ path, message: "duplicate" });
    keys.add(value);
  };
  content.fields.forEach((field, i) => {
    const path = `fields.${String(i)}`;
    unique(field.key, `${path}.key`);
    text(field.label, `${path}.label`);
    if (field.kind === "choice") {
      const options = field.options ?? [];
      if (options.length < L.choiceOptionsMin)
        issues.push({ path: `${path}.options`, message: "tooFew" });
      options.forEach((option, j) =>
        text(option.label, `${path}.options.${String(j)}.label`),
      );
    }
  });
  for (const stage of PERMIT_STAGES) {
    const items = content.stages[stage].flatMap((s) => s.items);
    if (items.length > L.itemsPerStageMax)
      issues.push({ path: `stages.${stage}`, message: "tooMany" });
    content.stages[stage].forEach((section, i) => {
      const path = `stages.${stage}.${String(i)}`;
      unique(section.key, `${path}.key`);
      text(section.title, `${path}.title`);
      if (section.items.length === 0)
        issues.push({ path: `${path}.items`, message: "required" });
      section.items.forEach((item, j) => {
        const itemPath = `${path}.items.${String(j)}`;
        unique(item.key, `${itemPath}.key`);
        text(item.text, `${itemPath}.text`, L.itemTextMin);
        if (
          item.kind === "reading" &&
          item.min != null &&
          item.max != null &&
          item.min > item.max
        )
          issues.push({ path: `${itemPath}.max`, message: "belowMin" });
        if (item.recheck && stage !== "activation")
          issues.push({
            path: `${itemPath}.recheck`,
            message: "activationOnly",
          });
      });
    });
  }
  content.slots.forEach((slot, i) => {
    unique(slot.key, `slots.${String(i)}.key`);
    if (slot.key === PERMIT_OTHER_SLOT)
      issues.push({ path: `slots.${String(i)}.key`, message: "reserved" });
    text(slot.name, `slots.${String(i)}.name`);
  });
  if (content.steps.length < L.stepsMin)
    issues.push({ path: "steps", message: "required" });
  content.steps.forEach((step, i) => {
    unique(step.key, `steps.${String(i)}.key`);
    text(step.name, `steps.${String(i)}.name`);
    if (step.roles.length === 0)
      issues.push({ path: `steps.${String(i)}.roles`, message: "required" });
  });
  return issues;
}

// ---- Effective status (T-107) ----------------------------------------------------------------

/** Approved or Active past the end time is Expired, before and after the job records it. */
/** The status people see, one word per permit (PLT-36, T-107). */
export type PermitDisplayStatus =
  | "draft"
  | "pending"
  | "underReview"
  | "approved"
  | "inForce"
  | "suspended"
  | "expired"
  | "closed"
  | "closedOut"
  | "cancelled"
  | "rejected";

export function permitDisplayStatus(item: {
  cancelled: boolean;
  rejected: boolean;
  effectiveStatus: PermitStatus;
  expiredAt: number | null;
  suspended: boolean;
  underReview: boolean;
}): PermitDisplayStatus {
  if (item.cancelled) return "cancelled";
  if (item.rejected) return "rejected";
  if (item.effectiveStatus === "closed")
    return item.expiredAt !== null ? "closedOut" : "closed";
  if (item.effectiveStatus === "expired") return "expired";
  if (item.effectiveStatus === "active")
    return item.suspended ? "suspended" : "inForce";
  if (item.effectiveStatus === "pending")
    return item.underReview ? "underReview" : "pending";
  return item.effectiveStatus === "approved" ? "approved" : "draft";
}

export function effectivePermitStatus(
  permit: { status: PermitStatus; endsAt: number },
  now: number,
): PermitStatus {
  if (
    (permit.status === "approved" || permit.status === "active") &&
    now >= permit.endsAt
  )
    return "expired";
  return permit.status;
}

/** Active, not suspended and not past its end. */
export function isPermitInForce(
  permit: { status: PermitStatus; endsAt: number; suspended: boolean },
  now: number,
): boolean {
  return effectivePermitStatus(permit, now) === "active" && !permit.suspended;
}

export function isPermitFinal(permit: {
  status: PermitStatus;
  cancelled: boolean;
  rejected: boolean;
}): boolean {
  return permit.status === "closed" || permit.cancelled || permit.rejected;
}

// ---- Workflow (T-105) ------------------------------------------------------------------------

export const PERMIT_TRANSITIONS = [
  "submit",
  "withdraw",
  "request_changes",
  "reject",
  "approve_step",
  "activate",
  "suspend",
  "resume",
  "extend",
  "request_closure",
  "close",
  "cancel",
] as const;
export type PermitTransition = (typeof PERMIT_TRANSITIONS)[number];

export type PermitActor =
  | "editor"
  | "requester_or_manager"
  | "signer"
  | "control"
  | "suspender"
  | "requester_or_person_in_charge"
  | "canceller";

export interface PermitWorkflowStep {
  name: PermitTransition;
  from: readonly PermitStatus[];
  /** null: the status doesn't change (a flag, a label, or the next approval step). */
  to: PermitStatus | null;
  actor: PermitActor;
  offline: false;
}

export const PERMIT_WORKFLOW: readonly PermitWorkflowStep[] = [
  {
    name: "submit",
    from: ["draft"],
    to: "pending",
    actor: "editor",
    offline: false,
  },
  {
    name: "withdraw",
    from: ["pending"],
    to: "draft",
    actor: "requester_or_manager",
    offline: false,
  },
  {
    name: "request_changes",
    from: ["pending"],
    to: "draft",
    actor: "signer",
    offline: false,
  },
  {
    name: "reject",
    from: ["pending"],
    to: null,
    actor: "signer",
    offline: false,
  },
  {
    name: "approve_step",
    from: ["pending"],
    to: null,
    actor: "signer",
    offline: false,
  },
  {
    name: "activate",
    from: ["approved"],
    to: "active",
    actor: "control",
    offline: false,
  },
  {
    name: "suspend",
    from: ["active"],
    to: null,
    actor: "suspender",
    offline: false,
  },
  {
    name: "resume",
    from: ["active"],
    to: null,
    actor: "control",
    offline: false,
  },
  {
    name: "extend",
    from: ["active"],
    to: null,
    actor: "control",
    offline: false,
  },
  {
    name: "request_closure",
    from: ["active"],
    to: null,
    actor: "requester_or_person_in_charge",
    offline: false,
  },
  {
    name: "close",
    from: ["active", "expired"],
    to: "closed",
    actor: "control",
    offline: false,
  },
  {
    name: "cancel",
    from: ["draft", "pending", "approved"],
    to: null,
    actor: "canceller",
    offline: false,
  },
];

export function permitStep(name: PermitTransition): PermitWorkflowStep {
  const step = PERMIT_WORKFLOW.find((entry) => entry.name === name);
  if (!step) throw new Error(`Unknown permit transition ${name}`);
  return step;
}

export interface PermitActorFacts {
  /** Requester, person in charge holding `.request`, or `.manage` (Draft). */
  editor: boolean;
  requester: boolean;
  personInCharge: boolean;
  manage: boolean;
  /** Eligible for the current step and not excluded (O-213). */
  signer: boolean;
  approve: boolean;
  control: boolean;
  reviewStarted: boolean;
  cancelled: boolean;
  rejected: boolean;
  suspended: boolean;
  closureRequested: boolean;
}

export function permitActorMayMove(
  step: PermitWorkflowStep,
  facts: PermitActorFacts,
  status: PermitStatus,
): boolean {
  if (facts.cancelled || facts.rejected) return false;
  switch (step.name) {
    case "suspend":
      if (facts.suspended || status !== "active") return false;
      break;
    case "resume":
      if (!facts.suspended) return false;
      break;
    case "extend":
      if (facts.suspended || status !== "active") return false;
      break;
    case "request_closure":
      if (facts.closureRequested) return false;
      break;
    default:
      break;
  }
  switch (step.actor) {
    case "editor":
      return facts.editor;
    case "requester_or_manager":
      return (facts.requester || facts.manage) && !facts.reviewStarted;
    case "signer":
      return facts.signer;
    case "control":
      return facts.control;
    case "suspender":
      return facts.personInCharge || facts.control || facts.approve;
    case "requester_or_person_in_charge":
      return facts.requester || facts.personInCharge;
    case "canceller":
      return facts.manage || (facts.requester && status !== "approved");
  }
}

/** The transitions the caller may take now (the web shows these buttons). */
export function allowedPermitTransitions(
  status: PermitStatus,
  facts: PermitActorFacts,
): PermitTransition[] {
  return PERMIT_WORKFLOW.filter(
    (step) =>
      step.from.includes(status) && permitActorMayMove(step, facts, status),
  ).map((step) => step.name);
}

// ---- Times (T-112, O-211, O-218) -------------------------------------------------------------

export function permitDurationMinutes(
  startsAt: number,
  endsAt: number,
): number {
  return Math.round((endsAt - startsAt) / MINUTE_MS);
}

export type PermitTimeIssue =
  "end_before_start" | "too_long" | "too_far_ahead" | "start_in_past";

/** O-211: the request's time window, checked on the page and the server. */
export function permitTimeIssues(
  startsAt: number | null,
  endsAt: number | null,
  maxHours: number,
  now: number,
): PermitTimeIssue[] {
  if (startsAt === null || endsAt === null) return [];
  const issues: PermitTimeIssue[] = [];
  if (endsAt <= startsAt) issues.push("end_before_start");
  else if (endsAt - startsAt > maxHours * HOUR_MS) issues.push("too_long");
  if (startsAt > now + PERMIT_LIMITS.startAheadDaysMax * 24 * HOUR_MS)
    issues.push("too_far_ahead");
  if (startsAt < now - PERMIT_LIMITS.startPastMinutesMax * MINUTE_MS)
    issues.push("start_in_past");
  return issues;
}

/** O-216: Approved permits may be activated from 15 minutes before the start until the end. */
export function inActivationWindow(
  permit: { startsAt: number; endsAt: number },
  now: number,
): boolean {
  return (
    now >= permit.startsAt - PERMIT_LIMITS.activationEarlyMinutes * MINUTE_MS &&
    now < permit.endsAt
  );
}

/** O-218: the latest end an extension may set. */
export function latestExtensionEnd(endsAt: number, maxHours: number): number {
  return endsAt + maxHours * HOUR_MS;
}

// ---- Readiness (T-108) -----------------------------------------------------------------------

export interface PermitCheckAnswer {
  key: string;
  answer?: PermitConfirmAnswer | null;
  reading?: number | null;
  note?: string | null;
}

export const PERMIT_READINESS_CODES = [
  "place_missing",
  "times_missing",
  "end_before_start",
  "too_long",
  "too_far_ahead",
  "start_in_past",
  "description_missing",
  "person_in_charge_missing",
  "field_missing",
  "check_missing",
  "check_failed",
  "reading_out_of_range",
  "slot_missing",
  "risk_assessment_missing",
  "crew_missing",
  "condition_unconfirmed",
  "crew_not_briefed",
] as const;
export type PermitReadinessCode = (typeof PERMIT_READINESS_CODES)[number];

export interface PermitReadinessIssue {
  code: PermitReadinessCode;
  /** The field, item, slot or condition key. */
  key?: string;
}

export type PermitReadinessStage =
  "request" | "activation" | "revalidation" | "closure";

/** Whether one answer passes its item (O-209). */
export function checkAnswerIssue(
  item: PermitCheckItemDef,
  answer: PermitCheckAnswer | undefined,
): "check_missing" | "check_failed" | "reading_out_of_range" | null {
  switch (item.kind) {
    case "confirm": {
      const value = answer?.answer;
      if (!value) return "check_missing";
      if (value === "na" && item.naAllowed !== true) return "check_failed";
      if (value === "no" && item.mustBeYes !== false) return "check_failed";
      return null;
    }
    case "reading": {
      const value = answer?.reading;
      if (value === null || value === undefined || Number.isNaN(value))
        return "check_missing";
      if (item.min != null && value < item.min) return "reading_out_of_range";
      if (item.max != null && value > item.max) return "reading_out_of_range";
      return null;
    }
    case "note":
      return item.required === true && !answer?.note?.trim()
        ? "check_missing"
        : null;
  }
}

/** Whether one answer passes (stored as `passed` on the check row). */
export function checkAnswerPasses(
  item: PermitCheckItemDef,
  answer: PermitCheckAnswer | undefined,
): boolean {
  return checkAnswerIssue(item, answer) === null;
}

export interface PermitReadinessInput {
  content: PermitTemplateContent;
  stage: PermitReadinessStage;
  answers: readonly PermitCheckAnswer[];
  now: number;
  /** request */
  request?: {
    areaId: string | null;
    description: string;
    personInChargeId: string | null;
    startsAt: number | null;
    endsAt: number | null;
    fieldValues: Record<string, unknown>;
    crewCount: number;
    riskAssessmentCount: number;
    filledSlots: readonly string[];
  };
  /** activation */
  conditionIds?: readonly string[];
  confirmedConditionIds?: readonly string[];
  crewBriefed?: boolean;
}

function fieldValueMissing(field: PermitFieldDef, value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (field.kind === "yes_no") return typeof value !== "boolean";
  return false;
}

/** T-108: what is missing or failing for a stage (empty = ready). */
export function permitReadiness(
  input: PermitReadinessInput,
): PermitReadinessIssue[] {
  const { content, stage } = input;
  const issues: PermitReadinessIssue[] = [];
  const byKey = new Map(input.answers.map((a) => [a.key, a]));
  const items =
    stage === "revalidation"
      ? recheckItems(content)
      : stageItems(
          content,
          stage === "request"
            ? "request"
            : stage === "activation"
              ? "activation"
              : "closure",
        );
  if (stage === "request" && input.request) {
    const r = input.request;
    if (!r.areaId) issues.push({ code: "place_missing" });
    if (r.description.trim().length < PERMIT_LIMITS.descriptionMin)
      issues.push({ code: "description_missing" });
    if (!r.personInChargeId) issues.push({ code: "person_in_charge_missing" });
    if (r.startsAt === null || r.endsAt === null)
      issues.push({ code: "times_missing" });
    for (const code of permitTimeIssues(
      r.startsAt,
      r.endsAt,
      content.validity.maxHours,
      input.now,
    ))
      issues.push({ code });
    for (const field of content.fields)
      if (field.required && fieldValueMissing(field, r.fieldValues[field.key]))
        issues.push({ code: "field_missing", key: field.key });
    for (const slot of content.slots)
      if (slot.required && !r.filledSlots.includes(slot.key))
        issues.push({ code: "slot_missing", key: slot.key });
    if (content.riskAssessment === "required" && r.riskAssessmentCount === 0)
      issues.push({ code: "risk_assessment_missing" });
    if (stageItems(content, "activation").length > 0 && r.crewCount === 0)
      issues.push({ code: "crew_missing" });
  }
  for (const item of items) {
    const issue = checkAnswerIssue(item, byKey.get(item.key));
    if (issue) issues.push({ code: issue, key: item.key });
  }
  if (stage === "activation") {
    const confirmed = new Set(input.confirmedConditionIds ?? []);
    for (const id of input.conditionIds ?? [])
      if (!confirmed.has(id))
        issues.push({ code: "condition_unconfirmed", key: id });
    if (input.crewBriefed !== true) issues.push({ code: "crew_not_briefed" });
  }
  return issues;
}

// ---- Requests --------------------------------------------------------------------------------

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
const bool = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => value === "true");
const instant = z.number().int().min(0);
const version = z.number().int().min(1);

export const createPermitTemplateRequestSchema = z.object({
  nameEn: trimmed(L.templateNameMin, L.templateNameMax),
  nameAr: trimmed(L.templateNameMin, L.templateNameMax),
  descriptionEn: optionalText(L.templateDescriptionMax),
  descriptionAr: optionalText(L.templateDescriptionMax),
  category: z.enum(PERMIT_CATEGORIES),
});
export type CreatePermitTemplateRequest = z.input<
  typeof createPermitTemplateRequestSchema
>;

export const updatePermitTemplateRequestSchema = z.object({
  nameEn: trimmed(L.templateNameMin, L.templateNameMax).optional(),
  nameAr: trimmed(L.templateNameMin, L.templateNameMax).optional(),
  descriptionEn: optionalText(L.templateDescriptionMax),
  descriptionAr: optionalText(L.templateDescriptionMax),
  category: z.enum(PERMIT_CATEGORIES).optional(),
});
export type UpdatePermitTemplateRequest = z.input<
  typeof updatePermitTemplateRequestSchema
>;

export const permitTemplateDraftRequestSchema = z.object({
  content: permitTemplateContentSchema,
  version,
});
export type PermitTemplateDraftRequest = z.input<
  typeof permitTemplateDraftRequestSchema
>;

export const publishPermitTemplateRequestSchema = z.object({
  changeNote: optionalText(L.changeNoteMax),
  version,
});
export type PublishPermitTemplateRequest = z.input<
  typeof publishPermitTemplateRequestSchema
>;

export const createPermitRequestSchema = z.union([
  z.object({ templateId: z.uuid() }),
  z.object({ copyFrom: z.uuid() }),
]);
export type CreatePermitRequest = z.input<typeof createPermitRequestSchema>;

const placeSchema = z
  .object({
    areaId: z.uuid().nullable().optional(),
    locationId: z.uuid().nullable().optional(),
    workZoneId: z.uuid().nullable().optional(),
  })
  .nullable()
  .optional();

const fieldValue = z.union([
  z.string().max(L.longTextValueMax),
  z.number(),
  z.boolean(),
  z.null(),
]);

export const updatePermitRequestSchema = z.object({
  version,
  description: z.string().trim().max(L.descriptionMax, "tooLong").optional(),
  place: placeSchema,
  startsAt: instant.nullable().optional(),
  endsAt: instant.nullable().optional(),
  personInChargeId: z.uuid().nullable().optional(),
  contractor: optionalText(L.contractorMax),
  equipment: optionalText(L.equipmentMax),
  fieldValues: z.record(z.string(), fieldValue).optional(),
});
export type UpdatePermitRequest = z.input<typeof updatePermitRequestSchema>;

export const permitCrewMemberSchema = z
  .object({
    workforceMemberId: z.uuid().nullable().optional(),
    name: optionalText(L.nameMax),
    company: optionalText(L.companyMax),
  })
  .superRefine((value, ctx) => {
    if (
      !value.workforceMemberId &&
      (!value.name || value.name.length < L.nameMin)
    )
      ctx.addIssue({ code: "custom", path: ["name"], message: "required" });
  });
export type PermitCrewMemberInput = z.input<typeof permitCrewMemberSchema>;

export const permitCrewRequestSchema = z.object({
  version,
  crew: z.array(permitCrewMemberSchema).max(L.crewMax, "tooMany"),
});
export type PermitCrewRequest = z.input<typeof permitCrewRequestSchema>;

export const permitRiskAssessmentsRequestSchema = z.object({
  version,
  revisionIds: z.array(z.uuid()).max(L.linksMax, "tooMany"),
});
export type PermitRiskAssessmentsRequest = z.input<
  typeof permitRiskAssessmentsRequestSchema
>;

export const permitCheckAnswerSchema = z.object({
  key,
  answer: z.enum(PERMIT_CONFIRM_ANSWERS).nullable().optional(),
  reading: z
    .number()
    .min(-L.readingAbsMax)
    .max(L.readingAbsMax)
    .nullable()
    .optional(),
  note: optionalText(L.noteMax),
});

const answers = z.array(permitCheckAnswerSchema).max(L.itemsPerStageMax);

export const permitChecksRequestSchema = z.object({ version, answers });
export type PermitChecksRequest = z.input<typeof permitChecksRequestSchema>;

const conditionsSchema = z
  .array(trimmed(L.conditionMin, L.conditionMax))
  .max(L.conditionsMax, "tooMany")
  .optional();

export const permitTransitionRequestSchema = z.discriminatedUnion("to", [
  z.object({ to: z.literal("submit"), version }),
  z.object({ to: z.literal("withdraw") }),
  z.object({
    to: z.literal("request_changes"),
    reason: trimmed(L.reasonMin, L.reasonMax),
  }),
  z.object({
    to: z.literal("reject"),
    reason: trimmed(L.reasonMin, L.reasonMax),
  }),
  z.object({
    to: z.literal("approve_step"),
    version,
    step: z.number().int().min(0),
    comment: optionalText(L.commentMax),
    conditions: conditionsSchema,
  }),
  z.object({
    to: z.literal("activate"),
    version,
    answers,
    conditionsConfirmed: z
      .array(z.string().max(64))
      .max(L.conditionsMax * L.stepsMax),
    crewBriefed: z.boolean(),
  }),
  z.object({
    to: z.literal("suspend"),
    reason: trimmed(L.reasonMin, L.shortReasonMax),
  }),
  z.object({
    to: z.literal("resume"),
    version,
    answers,
    note: optionalText(L.shortReasonMax),
  }),
  z.object({
    to: z.literal("extend"),
    version,
    endsAt: instant,
    reason: trimmed(L.reasonMin, L.shortReasonMax),
    answers,
  }),
  z.object({ to: z.literal("request_closure"), note: optionalText(L.noteMax) }),
  z.object({
    to: z.literal("close"),
    version,
    answers,
    note: optionalText(L.noteMax),
  }),
  z.object({
    to: z.literal("cancel"),
    reason: trimmed(L.reasonMin, L.reasonMax),
  }),
]);
export type PermitTransitionRequest = z.input<
  typeof permitTransitionRequestSchema
>;

export const permitActionRequestSchema = z.object({
  title: trimmed(5, 150),
  description: optionalText(4000),
  ownerId: z.uuid(),
  dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "invalidDate"),
  priority: z.enum(ACTION_PRIORITIES).optional(),
});
export type PermitActionRequest = z.input<typeof permitActionRequestSchema>;

export const PERMIT_FILTERS = [
  "in_force",
  "suspended",
  "pending",
  "approved",
  "expiring",
  "expired_open",
  "closed_today",
  "draft",
] as const;
export type PermitFilter = (typeof PERMIT_FILTERS)[number];

export const permitListQuerySchema = z.object({
  filter: z.enum(PERMIT_FILTERS).optional(),
  category: z.enum(PERMIT_CATEGORIES).optional(),
  template: z.uuid().optional(),
  place: z.uuid().optional(),
  /** A day in the company time zone: permits whose window touches it. */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /** US-080: permits whose window touches these days. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  mine: bool,
  /** Older closed and expired permits, cancelled and rejected ones too. */
  all: bool,
  search: z.string().trim().max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});
export type PermitListQuery = z.output<typeof permitListQuerySchema>;

export const MY_PERMIT_TABS = ["mine", "to_approve", "to_control"] as const;
export type MyPermitTab = (typeof MY_PERMIT_TABS)[number];

export const myPermitsQuerySchema = z.object({
  tab: z.enum(MY_PERMIT_TABS).default("mine"),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(50).default(50),
});
export type MyPermitsQuery = z.output<typeof myPermitsQuerySchema>;

// ---- Responses -------------------------------------------------------------------------------

export interface PermitPersonRefDto {
  id: string;
  name: string;
}

export interface PermitTemplateSummaryDto {
  id: string;
  name: PermitText;
  description: PermitText;
  category: PermitCategory;
  status: PermitTemplateStatus;
  publishedVersionNo: number | null;
  publishedAt: number | null;
  hasDraft: boolean;
  permitCount: number;
  seeded: boolean;
}

export interface PermitTemplateVersionDto {
  id: string;
  versionNo: number;
  state: PermitVersionState;
  changeNote: string | null;
  publishedAt: number | null;
  publishedBy: PermitPersonRefDto | null;
}

export interface PermitTemplateDto extends PermitTemplateSummaryDto {
  draft: {
    id: string;
    content: PermitTemplateContent;
    version: number;
    updatedAt: number;
  } | null;
  published: {
    id: string;
    versionNo: number;
    content: PermitTemplateContent;
  } | null;
  versions: PermitTemplateVersionDto[];
  /** The draft's publish issues (O-232). */
  issues: PermitTemplateIssue[];
  version: number;
}

export interface PermitTemplateListDto {
  items: PermitTemplateSummaryDto[];
  canManage: boolean;
}

/** What a requester picks from (US-048). */
export interface PermitTemplateOptionDto {
  id: string;
  name: PermitText;
  description: PermitText;
  category: PermitCategory;
  versionNo: number;
  riskAssessment: PermitRiskAssessmentMode;
  maxHours: number;
}

export interface PermitSummaryDto {
  id: string;
  projectId: string;
  projectCode: string;
  number: number;
  reference: string;
  templateId: string;
  templateName: PermitText;
  category: PermitCategory;
  description: string;
  areaId: string | null;
  placeName: string | null;
  startsAt: number | null;
  endsAt: number | null;
  originalEndsAt: number | null;
  status: PermitStatus;
  /** T-107: Expired as soon as the end passes. */
  effectiveStatus: PermitStatus;
  inForce: boolean;
  suspended: boolean;
  cancelled: boolean;
  rejected: boolean;
  closureRequested: boolean;
  underReview: boolean;
  /** 0-based index of the step being signed (Pending). */
  currentStep: number;
  stepCount: number;
  stepName: PermitText | null;
  requester: PermitPersonRefDto | null;
  personInCharge: PermitPersonRefDto | null;
  expiredAt: number | null;
  closedAt: number | null;
  riskAssessmentAttention: boolean;
  noEligibleApprover: boolean;
  updatedAt: number;
  version: number;
}

export interface PermitCrewDto {
  id: string;
  workforceMemberId: string | null;
  name: string;
  company: string | null;
  warnings: PermitCrewWarning[];
}

export type PermitCrewWarning =
  "not_assigned" | "inactive" | "document_expired";

export interface PermitRiskAssessmentDto {
  revisionId: string;
  seriesId: string;
  reference: string;
  title: string;
  highestResidual: RiskBandKey | null;
  reviewDueOn: string | null;
  usable: boolean;
  /** "superseded", "retired", "review_overdue" or null. */
  problem: "superseded" | "retired" | "review_overdue" | null;
}

export interface PermitCheckDto {
  occasion: string;
  key: string;
  answer: PermitConfirmAnswer | null;
  reading: number | null;
  note: string | null;
  passed: boolean;
  by: PermitPersonRefDto | null;
  at: number;
}

export interface PermitConditionDto {
  id: string;
  text: string;
}

export interface PermitApprovalDto {
  id: string;
  stepKey: string;
  stepIndex: number;
  round: number;
  decision: PermitApprovalDecision;
  comment: string | null;
  conditions: PermitConditionDto[];
  by: PermitPersonRefDto | null;
  at: number;
  voided: boolean;
}

export interface PermitExtensionDto {
  id: string;
  fromEndsAt: number;
  toEndsAt: number;
  reason: string;
  by: PermitPersonRefDto | null;
  at: number;
}

export interface PermitSuspensionDto {
  id: string;
  reason: string;
  suspendedAt: number;
  suspendedBy: PermitPersonRefDto | null;
  resumedAt: number | null;
  resumedBy: PermitPersonRefDto | null;
  resumeNote: string | null;
}

export interface PermitFileDto {
  id: string;
  fileId: string;
  slot: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBy: PermitPersonRefDto | null;
  uploadedAt: number;
  canRemove: boolean;
}

export interface PermitActionDto {
  id: string;
  reference: string;
  status: string;
  voided: boolean;
}

export interface PermitAccessDto {
  requester: boolean;
  personInCharge: boolean;
  editor: boolean;
  request: boolean;
  approve: boolean;
  control: boolean;
  manage: boolean;
  /** May sign the current step now. */
  signer: boolean;
  /** Why a `.approve` holder may not sign the current step. */
  signerBlock: "not_eligible" | "excluded" | null;
}

export interface PermitDto extends PermitSummaryDto {
  templateVersionId: string;
  templateVersionNo: number;
  currentTemplateVersionNo: number | null;
  content: PermitTemplateContent;
  locationId: string | null;
  workZoneId: string | null;
  contractor: string | null;
  equipment: string | null;
  fieldValues: Record<string, string | number | boolean | null>;
  round: number;
  crew: PermitCrewDto[];
  riskAssessments: PermitRiskAssessmentDto[];
  checks: PermitCheckDto[];
  approvals: PermitApprovalDto[];
  /** Conditions of the current round's approvals (shown at activation, O-215). */
  conditions: PermitConditionDto[];
  extensions: PermitExtensionDto[];
  suspensions: PermitSuspensionDto[];
  files: PermitFileDto[];
  actions: PermitActionDto[];
  /** Request readiness while Draft (T-108). */
  readiness: PermitReadinessIssue[];
  submittedAt: number | null;
  reviewStartedBy: PermitPersonRefDto | null;
  changesRequested: {
    by: PermitPersonRefDto | null;
    at: number;
    reason: string;
  } | null;
  rejectedReason: string | null;
  cancelReason: string | null;
  approvedAt: number | null;
  activatedAt: number | null;
  activatedBy: PermitPersonRefDto | null;
  closureRequestNote: string | null;
  closedBy: PermitPersonRefDto | null;
  closingNote: string | null;
  copiedFrom: string | null;
  createdAt: number;
  extensionCount: number;
  access: PermitAccessDto;
  transitions: PermitTransition[];
  canEdit: boolean;
  canEditCrew: boolean;
  canAddFiles: boolean;
  canRelink: boolean;
  canComment: boolean;
  canRaiseActions: boolean;
  /** The project accepts records (activate, resume, extend; O-224). */
  accepting: boolean;
}

export interface PermitCountsDto {
  inForce: number;
  suspended: number;
  pending: number;
  approved: number;
  expiring: number;
  expiredOpen: number;
  closedToday: number;
  draft: number;
}

export interface PermitPageDto {
  items: PermitSummaryDto[];
  total: number;
  counts: PermitCountsDto;
  canRequest: boolean;
}

export interface PermitBoardDto {
  areas: {
    areaId: string | null;
    areaName: string | null;
    permits: PermitSummaryDto[];
  }[];
}

export interface MyPermitsPageDto {
  items: PermitSummaryDto[];
  total: number;
  counts: Record<MyPermitTab, number>;
}

export interface PermitNearbyDto {
  items: PermitSummaryDto[];
}

/** For the risk assessment picker (US-048). */
export interface PermitRiskAssessmentOptionDto {
  revisionId: string;
  reference: string;
  title: string;
  highestResidual: RiskBandKey | null;
  reviewDueOn: string | null;
}
