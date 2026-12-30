import {
  PERMIT_APPROVAL_DECISIONS,
  PERMIT_CATEGORIES,
  PERMIT_CONFIRM_ANSWERS,
  PERMIT_STATUSES,
  PERMIT_TEMPLATE_STATUSES,
  PERMIT_VERSION_STATES,
  type PermitConditionDto,
  type PermitTemplateContent,
} from "@hse/shared";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { primaryKey } from "../../database/columns";
import { place, project } from "../project";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const audit = () => ({
  createdAt: timestamp("created_at").notNull(),
  createdBy: text("created_by"),
  updatedAt: timestamp("updated_at").notNull(),
  updatedBy: text("updated_by"),
});

/** US-047 (T-104): a company permit type. Never deleted once used. */
export const permitTemplate = sqliteTable(
  "permit_template",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    nameEn: text("name_en").notNull(),
    nameAr: text("name_ar").notNull(),
    nameKeyEn: text("name_key_en").notNull(),
    nameKeyAr: text("name_key_ar").notNull(),
    descriptionEn: text("description_en"),
    descriptionAr: text("description_ar"),
    category: text("category", { enum: PERMIT_CATEGORIES }).notNull(),
    status: text("status", { enum: PERMIT_TEMPLATE_STATUSES }).notNull(),
    publishedVersionId: text("published_version_id"),
    seedKey: text("seed_key"),
    version: integer("version").notNull().default(1),
    ...audit(),
  },
  (table) => [
    index("permit_template_company_idx").on(table.companyId, table.status),
    uniqueIndex("permit_template_name_en_unique").on(
      table.companyId,
      table.nameKeyEn,
    ),
    uniqueIndex("permit_template_name_ar_unique").on(
      table.companyId,
      table.nameKeyAr,
    ),
    uniqueIndex("permit_template_seed_unique").on(
      table.companyId,
      table.seedKey,
    ),
  ],
);

/** T-104: immutable once published (trigger). At most one draft per template. */
export const permitTemplateVersion = sqliteTable(
  "permit_template_version",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    templateId: text("template_id")
      .notNull()
      .references(() => permitTemplate.id),
    versionNo: integer("version_no").notNull(),
    state: text("state", { enum: PERMIT_VERSION_STATES }).notNull(),
    content: text("content", { mode: "json" })
      .$type<PermitTemplateContent>()
      .notNull(),
    changeNote: text("change_note"),
    publishedAt: timestamp("published_at"),
    publishedBy: text("published_by"),
    version: integer("version").notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex("permit_template_version_no_unique").on(
      table.templateId,
      table.versionNo,
    ),
    uniqueIndex("permit_template_version_draft_unique")
      .on(table.templateId)
      .where(sql`state = 'draft'`),
  ],
);

/**
 * PLT-36: one permit of one project, pinned to one template version. Never deleted; a Closed
 * permit never changes (triggers).
 */
export const permit = sqliteTable(
  "permit",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id),
    number: integer("number").notNull(),
    templateId: text("template_id")
      .notNull()
      .references(() => permitTemplate.id),
    templateVersionId: text("template_version_id")
      .notNull()
      .references(() => permitTemplateVersion.id),
    category: text("category", { enum: PERMIT_CATEGORIES }).notNull(),
    status: text("status", { enum: PERMIT_STATUSES }).notNull(),
    description: text("description").notNull(),
    /** T-159: normalised text for search. */
    searchKey: text("search_key").notNull().default(""),
    areaId: text("area_id").references(() => place.id),
    locationId: text("location_id").references(() => place.id),
    workZoneId: text("work_zone_id").references(() => place.id),
    startsAt: timestamp("starts_at"),
    endsAt: timestamp("ends_at"),
    originalEndsAt: timestamp("original_ends_at"),
    extensionCount: integer("extension_count").notNull().default(0),
    requesterId: text("requester_id").notNull(),
    personInChargeId: text("person_in_charge_id"),
    contractor: text("contractor"),
    equipment: text("equipment"),
    fieldValues: text("field_values", { mode: "json" })
      .$type<Record<string, string | number | boolean | null>>()
      .notNull(),
    copiedFromId: text("copied_from_id"),
    currentStep: integer("current_step").notNull().default(0),
    round: integer("round").notNull().default(0),
    submittedAt: timestamp("submitted_at"),
    submittedBy: text("submitted_by"),
    reviewStartedAt: timestamp("review_started_at"),
    reviewStartedBy: text("review_started_by"),
    changesRequestedAt: timestamp("changes_requested_at"),
    changesRequestedBy: text("changes_requested_by"),
    changesRequestedReason: text("changes_requested_reason"),
    rejectedAt: timestamp("rejected_at"),
    rejectedBy: text("rejected_by"),
    rejectedReason: text("rejected_reason"),
    approvedAt: timestamp("approved_at"),
    activatedAt: timestamp("activated_at"),
    activatedBy: text("activated_by"),
    activationConfirmations: text("activation_confirmations", {
      mode: "json",
    }).$type<{
      conditions: string[];
      crewBriefed: boolean;
    }>(),
    suspended: integer("suspended", { mode: "boolean" })
      .notNull()
      .default(false),
    closureRequestedAt: timestamp("closure_requested_at"),
    closureRequestedBy: text("closure_requested_by"),
    closureRequestNote: text("closure_request_note"),
    closedAt: timestamp("closed_at"),
    closedBy: text("closed_by"),
    closingNote: text("closing_note"),
    expiredAt: timestamp("expired_at"),
    cancelledAt: timestamp("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    cancelReason: text("cancel_reason"),
    riskAssessmentAttention: integer("risk_assessment_attention", {
      mode: "boolean",
    })
      .notNull()
      .default(false),
    version: integer("version").notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex("permit_number_unique").on(table.projectId, table.number),
    index("permit_project_idx").on(
      table.companyId,
      table.projectId,
      table.status,
    ),
    index("permit_ends_idx").on(table.status, table.endsAt),
    index("permit_requester_idx").on(table.companyId, table.requesterId),
    index("permit_template_idx").on(table.templateId),
  ],
);

/** O-212: the crew (a workforce member or a name with a company). */
export const permitCrew = sqliteTable(
  "permit_crew",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    permitId: text("permit_id")
      .notNull()
      .references(() => permit.id),
    position: integer("position").notNull(),
    workforceMemberId: text("workforce_member_id"),
    name: text("name").notNull(),
    company: text("company"),
    createdAt: timestamp("created_at").notNull(),
    createdBy: text("created_by"),
  },
  (table) => [index("permit_crew_idx").on(table.permitId)],
);

/** T-110: a link to an approved risk assessment revision. */
export const permitRiskAssessment = sqliteTable(
  "permit_risk_assessment",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    permitId: text("permit_id")
      .notNull()
      .references(() => permit.id),
    revisionId: text("revision_id").notNull(),
    seriesId: text("series_id").notNull(),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at").notNull(),
    createdBy: text("created_by"),
  },
  (table) => [
    index("permit_risk_assessment_idx").on(table.permitId),
    index("permit_risk_assessment_revision_idx").on(table.revisionId),
  ],
);

/** T-106: one row per step decision per round. Voided when the round is sent back. */
export const permitApproval = sqliteTable(
  "permit_approval",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    permitId: text("permit_id")
      .notNull()
      .references(() => permit.id),
    stepKey: text("step_key").notNull(),
    stepIndex: integer("step_index").notNull(),
    round: integer("round").notNull(),
    decision: text("decision", { enum: PERMIT_APPROVAL_DECISIONS }).notNull(),
    comment: text("comment"),
    conditions: text("conditions", { mode: "json" })
      .$type<PermitConditionDto[]>()
      .notNull(),
    decidedBy: text("decided_by").notNull(),
    decidedAt: timestamp("decided_at").notNull(),
    voidedAt: timestamp("voided_at"),
  },
  (table) => [
    index("permit_approval_idx").on(table.permitId, table.round),
    uniqueIndex("permit_approval_step_unique")
      .on(table.permitId, table.round, table.stepIndex)
      .where(sql`decision = 'approved'`),
  ],
);

/** Answers per stage and occasion (`request`, `activation`, `resume-1`, `extension-2`, `closure`). */
export const permitCheck = sqliteTable(
  "permit_check",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    permitId: text("permit_id")
      .notNull()
      .references(() => permit.id),
    occasion: text("occasion").notNull(),
    itemKey: text("item_key").notNull(),
    answer: text("answer", { enum: PERMIT_CONFIRM_ANSWERS }),
    reading: real("reading"),
    note: text("note"),
    passed: integer("passed", { mode: "boolean" }).notNull(),
    answeredBy: text("answered_by").notNull(),
    answeredAt: timestamp("answered_at").notNull(),
  },
  (table) => [
    index("permit_check_idx").on(table.permitId),
    uniqueIndex("permit_check_unique").on(
      table.permitId,
      table.occasion,
      table.itemKey,
    ),
  ],
);

/** O-218. */
export const permitExtension = sqliteTable(
  "permit_extension",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    permitId: text("permit_id")
      .notNull()
      .references(() => permit.id),
    fromEndsAt: timestamp("from_ends_at").notNull(),
    toEndsAt: timestamp("to_ends_at").notNull(),
    reason: text("reason").notNull(),
    extendedBy: text("extended_by").notNull(),
    extendedAt: timestamp("extended_at").notNull(),
  },
  (table) => [index("permit_extension_idx").on(table.permitId)],
);

/** O-217. */
export const permitSuspension = sqliteTable(
  "permit_suspension",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    permitId: text("permit_id")
      .notNull()
      .references(() => permit.id),
    reason: text("reason").notNull(),
    suspendedAt: timestamp("suspended_at").notNull(),
    suspendedBy: text("suspended_by").notNull(),
    resumedAt: timestamp("resumed_at"),
    resumedBy: text("resumed_by"),
    resumeNote: text("resume_note"),
  },
  (table) => [index("permit_suspension_idx").on(table.permitId)],
);

/** O-225: attachments in the template's slots. Never removed after submit. */
export const permitFile = sqliteTable(
  "permit_file",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    permitId: text("permit_id")
      .notNull()
      .references(() => permit.id),
    fileId: text("file_id").notNull(),
    slot: text("slot").notNull(),
    removedAt: timestamp("removed_at"),
    removedBy: text("removed_by"),
    createdAt: timestamp("created_at").notNull(),
    createdBy: text("created_by").notNull(),
  },
  (table) => [index("permit_file_idx").on(table.permitId)],
);

export type PermitTemplateRow = typeof permitTemplate.$inferSelect;
export type PermitTemplateVersionRow =
  typeof permitTemplateVersion.$inferSelect;
export type PermitRow = typeof permit.$inferSelect;
export type PermitCrewRow = typeof permitCrew.$inferSelect;
export type PermitRiskAssessmentRow = typeof permitRiskAssessment.$inferSelect;
export type PermitApprovalRow = typeof permitApproval.$inferSelect;
export type PermitCheckRow = typeof permitCheck.$inferSelect;
export type PermitExtensionRow = typeof permitExtension.$inferSelect;
export type PermitSuspensionRow = typeof permitSuspension.$inferSelect;
export type PermitFileRow = typeof permitFile.$inferSelect;
