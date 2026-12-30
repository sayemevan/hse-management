import {
  CONTROL_DUE_KINDS,
  CONTROL_LEVELS,
  CONTROL_STATUSES,
  type PersonAtRisk,
  RISK_ASSESSMENT_KINDS,
  RISK_ASSESSMENT_STATUSES,
  RISK_BAND_KEYS,
  type RiskText,
} from "@hse/shared";
import { sql } from "drizzle-orm";
import {
  index,
  integer,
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

/** O-189: the company list of hazard types. Never deleted once used. */
export const riskHazardType = sqliteTable(
  "risk_hazard_type",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    nameEn: text("name_en"),
    nameAr: text("name_ar"),
    nameKeyEn: text("name_key_en"),
    nameKeyAr: text("name_key_ar"),
    position: integer("position").notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    seedKey: text("seed_key"),
    ...audit(),
  },
  (table) => [
    index("risk_hazard_type_company_idx").on(table.companyId, table.position),
    uniqueIndex("risk_hazard_type_seed_unique").on(
      table.companyId,
      table.seedKey,
    ),
  ],
);

/**
 * PLT-35 (T-95): one row per revision of an assessment. Revisions of one assessment share
 * `series_id` and `number`. Never deleted; Approved and Superseded revisions never change
 * their content (triggers).
 */
export const riskAssessment = sqliteTable(
  "risk_assessment",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    projectId: text("project_id")
      .notNull()
      .references(() => project.id),
    seriesId: text("series_id").notNull(),
    number: integer("number").notNull(),
    revision: integer("revision").notNull(),
    kind: text("kind", { enum: RISK_ASSESSMENT_KINDS }).notNull(),
    title: text("title").notNull(),
    /** T-159: normalised text for search. */
    searchKey: text("search_key").notNull().default(""),
    scope: text("scope").notNull(),
    referencesText: text("references_text"),
    areaId: text("area_id").references(() => place.id),
    locationId: text("location_id").references(() => place.id),
    workZoneId: text("work_zone_id").references(() => place.id),
    workStartOn: text("work_start_on"),
    workEndOn: text("work_end_on"),
    ownerId: text("owner_id").notNull(),
    status: text("status", { enum: RISK_ASSESSMENT_STATUSES }).notNull(),
    /** O-195: the matrix version every rating of this revision uses. */
    matrixVersion: integer("matrix_version").notNull(),
    highestInitial: text("highest_initial", { enum: RISK_BAND_KEYS }),
    highestResidual: text("highest_residual", { enum: RISK_BAND_KEYS }),
    copiedFromId: text("copied_from_id"),
    changeNote: text("change_note"),
    submittedAt: timestamp("submitted_at"),
    submittedBy: text("submitted_by"),
    reviewStartedAt: timestamp("review_started_at"),
    reviewStartedBy: text("review_started_by"),
    returnedAt: timestamp("returned_at"),
    returnedBy: text("returned_by"),
    returnReason: text("return_reason"),
    approvedAt: timestamp("approved_at"),
    approvedBy: text("approved_by"),
    approvalNote: text("approval_note"),
    selfApproved: integer("self_approved", { mode: "boolean" })
      .notNull()
      .default(false),
    reviewDueOn: text("review_due_on"),
    supersededAt: timestamp("superseded_at"),
    supersededById: text("superseded_by_id"),
    cancelledAt: timestamp("cancelled_at"),
    cancelledBy: text("cancelled_by"),
    cancelReason: text("cancel_reason"),
    retiredAt: timestamp("retired_at"),
    retiredBy: text("retired_by"),
    retireReason: text("retire_reason"),
    version: integer("version").notNull().default(1),
    ...audit(),
  },
  (table) => [
    uniqueIndex("risk_assessment_number_unique").on(
      table.projectId,
      table.number,
      table.revision,
    ),
    index("risk_assessment_series_idx").on(table.seriesId, table.revision),
    index("risk_assessment_project_idx").on(
      table.companyId,
      table.projectId,
      table.status,
    ),
    // T-95: one open revision per assessment.
    uniqueIndex("risk_assessment_open_unique")
      .on(table.seriesId)
      .where(sql`status in ('draft', 'submitted') and cancelled_at is null`),
  ],
);

/** US-059: the assessment team (a user, a workforce member or a name). */
export const riskAssessmentMember = sqliteTable(
  "risk_assessment_member",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    assessmentId: text("assessment_id")
      .notNull()
      .references(() => riskAssessment.id),
    position: integer("position").notNull(),
    userId: text("user_id"),
    workforceMemberId: text("workforce_member_id"),
    name: text("name").notNull(),
    company: text("company"),
    role: text("role"),
    createdAt: timestamp("created_at").notNull(),
    createdBy: text("created_by"),
  },
  (table) => [index("risk_assessment_member_idx").on(table.assessmentId)],
);

/** US-060: job steps / activities. `origin_id`: the same step in the previous revision. */
export const riskAssessmentStep = sqliteTable(
  "risk_assessment_step",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    assessmentId: text("assessment_id")
      .notNull()
      .references(() => riskAssessment.id),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    originId: text("origin_id"),
  },
  (table) => [index("risk_assessment_step_idx").on(table.assessmentId)],
);

/** US-060 – US-062: hazards with their initial and residual rating snapshots (T-87). */
export const riskAssessmentHazard = sqliteTable(
  "risk_assessment_hazard",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    assessmentId: text("assessment_id")
      .notNull()
      .references(() => riskAssessment.id),
    stepId: text("step_id")
      .notNull()
      .references(() => riskAssessmentStep.id),
    position: integer("position").notNull(),
    hazardTypeId: text("hazard_type_id")
      .notNull()
      .references(() => riskHazardType.id),
    description: text("description").notNull(),
    personsAtRisk: text("persons_at_risk", { mode: "json" })
      .$type<PersonAtRisk[]>()
      .notNull(),
    initialLikelihood: integer("initial_likelihood"),
    initialConsequence: integer("initial_consequence"),
    initialScore: integer("initial_score"),
    initialBand: text("initial_band", { enum: RISK_BAND_KEYS }),
    initialBandLabel: text("initial_band_label", {
      mode: "json",
    }).$type<RiskText>(),
    residualLikelihood: integer("residual_likelihood"),
    residualConsequence: integer("residual_consequence"),
    residualScore: integer("residual_score"),
    residualBand: text("residual_band", { enum: RISK_BAND_KEYS }),
    residualBandLabel: text("residual_band_label", {
      mode: "json",
    }).$type<RiskText>(),
    originId: text("origin_id"),
  },
  (table) => [
    index("risk_assessment_hazard_idx").on(table.assessmentId),
    index("risk_assessment_hazard_type_idx").on(table.hazardTypeId),
  ],
);

/** US-062: control measures. Actions are raised against the control (T-102). */
export const riskAssessmentControl = sqliteTable(
  "risk_assessment_control",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    assessmentId: text("assessment_id")
      .notNull()
      .references(() => riskAssessment.id),
    hazardId: text("hazard_id")
      .notNull()
      .references(() => riskAssessmentHazard.id),
    position: integer("position").notNull(),
    level: text("level", { enum: CONTROL_LEVELS }).notNull(),
    description: text("description").notNull(),
    status: text("status", { enum: CONTROL_STATUSES }).notNull(),
    responsibleUserId: text("responsible_user_id"),
    responsibleName: text("responsible_name"),
    dueKind: text("due_kind", { enum: CONTROL_DUE_KINDS }),
    dueOn: text("due_on"),
    originId: text("origin_id"),
  },
  (table) => [
    index("risk_assessment_control_idx").on(table.assessmentId),
    index("risk_assessment_control_origin_idx").on(table.originId),
  ],
);

/** US-059 (O-198): attachments. A new revision links the same files. */
export const riskAssessmentFile = sqliteTable(
  "risk_assessment_file",
  {
    ...primaryKey(),
    companyId: text("company_id").notNull(),
    assessmentId: text("assessment_id")
      .notNull()
      .references(() => riskAssessment.id),
    fileId: text("file_id").notNull(),
    caption: text("caption"),
    removedAt: timestamp("removed_at"),
    removedBy: text("removed_by"),
    createdAt: timestamp("created_at").notNull(),
    createdBy: text("created_by").notNull(),
  },
  (table) => [index("risk_assessment_file_idx").on(table.assessmentId)],
);

export type RiskHazardTypeRow = typeof riskHazardType.$inferSelect;
export type RiskAssessmentRow = typeof riskAssessment.$inferSelect;
export type RiskAssessmentMemberRow = typeof riskAssessmentMember.$inferSelect;
export type RiskAssessmentStepRow = typeof riskAssessmentStep.$inferSelect;
export type RiskAssessmentHazardRow = typeof riskAssessmentHazard.$inferSelect;
export type RiskAssessmentControlRow =
  typeof riskAssessmentControl.$inferSelect;
export type RiskAssessmentFileRow = typeof riskAssessmentFile.$inferSelect;
