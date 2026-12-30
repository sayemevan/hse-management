import { searchCondition } from "../../platform/search";
import {
  ACTIVITY_ACTIONS,
  type ActivityEntryDto,
  allowedPermitTransitions,
  checkAnswerPasses,
  COMMENT_LIMITS,
  type CommentDto,
  type CommentPageDto,
  effectivePermitStatus,
  generateId,
  isCompanyWideRole,
  isPermitInForce,
  type MyPermitsPageDto,
  type MyPermitsQuery,
  type MyPermitTab,
  recordNumberFor,
  PERMIT_LIMITS,
  PERMIT_OTHER_SLOT,
  type PermitAccessDto,
  type PermitActionDto,
  type PermitApprovalDto,
  type PermitBoardDto,
  type PermitCheckAnswer,
  type PermitCheckDto,
  type PermitConditionDto,
  type PermitCountsDto,
  type PermitCrewDto,
  type PermitCrewWarning,
  type PermitDto,
  type PermitFieldDef,
  type PermitFileDto,
  type PermitListQuery,
  type PermitNearbyDto,
  type PermitPageDto,
  type PermitPersonRefDto,
  permitReadiness,
  type PermitReadinessIssue,
  permitReference,
  type PermitRiskAssessmentDto,
  type PermitRiskAssessmentOptionDto,
  type PermitSummaryDto,
  type PermitTemplateContent,
  permitTimeIssues,
  type PermitTransition,
  stageItems,
  type TimelinePageDto,
  type UpdatePermitRequest,
  zonedDayStart,
  zonedIsoDate,
  normalizeSearchText,
  addIsoDays,
} from "@hse/shared";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";

import type { Principal } from "../../core/auth/principal";
import type { TenantCompany } from "../../core/context/tenant";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  ValidationError,
} from "../../core/errors/app-error";
import { type Statement, UnitOfWork } from "../../database/unit-of-work";
import { parseActivityCursor } from "../../platform/activity";
import { type CommentTarget, parseCommentCursor } from "../../platform/comment";
import {
  file as fileTable,
  type OpenedFile,
} from "../../platform/file-storage";
import { ActionDirectory } from "../action";
import { userSummaries } from "../identity";
import { ProjectArchivedError, withRecordNumber } from "../project";
import { RiskAssessmentDirectory } from "../risk-assessment";
import { WorkforceDirectory } from "../workforce";
import {
  PermitContext,
  type PermitNaming,
  type PermitProject,
} from "./permit-context";
import {
  PermitDurationError,
  PermitExpiredError,
  ProjectNotAcceptingError,
  PermitFileLimitError,
  PermitLimitError,
  PermitLockedError,
  PermitNotEditorError,
  PermitRiskAssessmentNotUsableError,
  PermitTemplateInactiveError,
  PermitTransitionError,
} from "./permit.errors";
import {
  permit,
  permitApproval,
  type PermitApprovalRow,
  permitCheck,
  type PermitCheckRow,
  permitCrew,
  type PermitCrewRow,
  permitExtension,
  permitFile,
  type PermitFileRow,
  permitRiskAssessment,
  type PermitRiskAssessmentRow,
  type PermitRow,
  permitSuspension,
  permitTemplate,
  type PermitTemplateRow,
  permitTemplateVersion,
  type PermitTemplateVersionRow,
} from "./permit.schema";
import { PermitTemplateService } from "./template.service";

export const PERMIT_NUMBER_INDEX = "permit.project_id, permit.number";
/** SQLite raises this for `json('…')`: a guard of the batch failed (T-58 pattern). */
const GUARD = "malformed JSON";
/** O-224: create, copy, submit and approve (planning continues on On Hold projects). */
export const PLANNING_STATUSES = ["mobilization", "active", "on_hold"];
/** O-224: activate, resume and extend only where the project accepts records. */
export const WORKING_STATUSES = ["mobilization", "active"];

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

type FieldValues = Record<string, string | number | boolean | null>;

/** T-111: what the caller may do with one permit. */
export interface PermitAccess {
  userId: string;
  granted: ReadonlySet<string>;
  archived: boolean;
  view: boolean;
  request: boolean;
  approve: boolean;
  control: boolean;
  manage: boolean;
  requester: boolean;
  personInCharge: boolean;
  /** May change a Draft: requester, person in charge holding `.request`, or `.manage`. */
  editor: boolean;
}

export interface Loaded {
  row: PermitRow;
  project: PermitProject;
  access: PermitAccess;
  template: PermitTemplateRow;
  version: PermitTemplateVersionRow;
  content: PermitTemplateContent;
}

/** T-111: the one access rule. */
export function permitAccess(
  userId: string,
  granted: ReadonlySet<string>,
  row: Pick<PermitRow, "requesterId" | "personInChargeId">,
  archived: boolean,
): PermitAccess {
  const request = granted.has("projects.permits.request");
  const manage = granted.has("projects.permits.manage");
  const requester = row.requesterId === userId;
  const personInCharge = row.personInChargeId === userId;
  return {
    userId,
    granted,
    archived,
    view: granted.has("projects.permits.view"),
    request,
    approve: granted.has("projects.permits.approve"),
    control: granted.has("projects.permits.control"),
    manage,
    requester,
    personInCharge,
    editor: requester || (personInCharge && request) || manage,
  };
}

/** Approved, Active, Expired and Closed permits, not cancelled: every `.view` holder (O-223). */
export function isPublicPermit(
  row: Pick<PermitRow, "status" | "cancelledAt">,
): boolean {
  return (
    row.cancelledAt === null &&
    ["approved", "active", "closed", "expired"].includes(row.status)
  );
}

/**
 * O-223 (as built): Drafts are seen by the requester, the person in charge, `.control` and
 * `.manage`; submitted permits not yet approved (Pending, Rejected, Cancelled after submit) also
 * by `.approve` holders; the rest by every reader.
 */
export function mayViewPermit(
  access: PermitAccess,
  row: Pick<PermitRow, "status" | "cancelledAt">,
): boolean {
  if (
    access.requester ||
    access.personInCharge ||
    access.control ||
    access.manage
  )
    return true;
  if (row.status === "draft") return false;
  if (isPublicPermit(row))
    return access.view || access.approve || access.request;
  return access.approve;
}

export function placeOf(
  row: Pick<PermitRow, "areaId" | "locationId" | "workZoneId">,
): string | null {
  return row.workZoneId ?? row.locationId ?? row.areaId;
}

function errorText(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error);
}

/** 409 CONFLICT: the page holds an older version. */
export class StalePermitError extends ConflictError {
  constructor() {
    super(
      "Someone else changed this permit. Reload to see the latest version.",
    );
  }
}

export function answersOf(
  rows: readonly PermitCheckRow[],
  occasion: string,
): PermitCheckAnswer[] {
  return rows
    .filter((r) => r.occasion === occasion)
    .map((r) => ({
      key: r.itemKey,
      answer: r.answer,
      reading: r.reading,
      note: r.note,
    }));
}

/** T-111: the permits a reader sees, for the lists and global search; undefined = all. */
export function permitVisibility(
  userId: string,
  granted: ReadonlySet<string>,
): SQL | undefined {
  if (
    granted.has("projects.permits.control") ||
    granted.has("projects.permits.manage")
  )
    return undefined;
  const own = or(
    eq(permit.requesterId, userId),
    eq(permit.personInChargeId, userId),
  );
  const conditions: (SQL | undefined)[] = [own];
  if (
    granted.has("projects.permits.view") ||
    granted.has("projects.permits.approve") ||
    granted.has("projects.permits.request")
  )
    conditions.push(
      and(
        isNull(permit.cancelledAt),
        inArray(permit.status, ["approved", "active", "closed", "expired"]),
      ),
    );
  if (granted.has("projects.permits.approve"))
    conditions.push(ne(permit.status, "draft"));
  return or(...conditions);
}

/** PLT-36, US-047, US-048: permits, access, lists, request editing, files, history, comments. */
export class PermitService {
  readonly templates: PermitTemplateService;

  constructor(readonly ctx: PermitContext) {
    this.templates = new PermitTemplateService(ctx);
  }

  naming(loaded: Pick<Loaded, "row" | "project" | "template">): PermitNaming {
    return {
      row: loaded.row,
      project: loaded.project,
      template: loaded.template,
    };
  }

  // ---- Loading and access ----------------------------------------------------------------

  async findRow(
    companyId: string,
    projectId: string,
    id: string,
  ): Promise<PermitRow | undefined> {
    return this.ctx.db
      .select()
      .from(permit)
      .where(
        and(
          eq(permit.companyId, companyId),
          eq(permit.projectId, projectId),
          eq(permit.id, id),
        ),
      )
      .get();
  }

  async templateAndVersion(
    row: Pick<PermitRow, "templateId" | "templateVersionId">,
  ): Promise<{
    template: PermitTemplateRow;
    version: PermitTemplateVersionRow;
  }> {
    const [template, version] = await Promise.all([
      this.ctx.db
        .select()
        .from(permitTemplate)
        .where(eq(permitTemplate.id, row.templateId))
        .get(),
      this.ctx.db
        .select()
        .from(permitTemplateVersion)
        .where(eq(permitTemplateVersion.id, row.templateVersionId))
        .get(),
    ]);
    if (!template || !version)
      throw new Error("Permit template version missing");
    return { template, version };
  }

  async load(
    tenant: Pick<TenantCompany, "id">,
    project: PermitProject,
    principal: Principal,
    id: string,
  ): Promise<Loaded> {
    const row = await this.findRow(tenant.id, project.id, id);
    if (!row) throw new NotFoundError();
    const granted = await this.ctx.projectPermissions(
      principal.userId,
      tenant.id,
      project.id,
    );
    const access = permitAccess(
      principal.userId,
      granted,
      row,
      project.status === "archived",
    );
    if (!mayViewPermit(access, row)) throw new NotFoundError();
    const { template, version } = await this.templateAndVersion(row);
    return {
      row,
      project,
      access,
      template,
      version,
      content: version.content,
    };
  }

  /** T-41, T-111: may this user see the permit now? Used for notification recipients. */
  canSee(row: PermitRow): (userId: string) => Promise<boolean> {
    return async (userId) => {
      const granted = await this.ctx.projectPermissions(
        userId,
        row.companyId,
        row.projectId,
      );
      if (!granted.has("projects.view")) return false;
      return mayViewPermit(permitAccess(userId, granted, row, false), row);
    };
  }

  assertOpenProject(loaded: Loaded): void {
    if (loaded.access.archived) throw new ProjectArchivedError();
  }

  assertPlanning(project: PermitProject): void {
    if (project.status === "archived") throw new ProjectArchivedError();
    if (!PLANNING_STATUSES.includes(project.status))
      throw new ProjectNotAcceptingError(project.status);
  }

  assertWorking(project: PermitProject): void {
    if (project.status === "archived") throw new ProjectArchivedError();
    if (!WORKING_STATUSES.includes(project.status))
      throw new ProjectNotAcceptingError(project.status);
  }

  /** Draft content changes (US-048). */
  assertDraftEditor(loaded: Loaded): void {
    this.assertOpenProject(loaded);
    if (loaded.row.status !== "draft" || loaded.row.cancelledAt !== null)
      throw new PermitLockedError();
    if (!loaded.access.editor) throw new PermitNotEditorError();
  }

  /** T-107: writes that need Approved or Active are refused once the end has passed. */
  assertNotExpired(row: PermitRow): void {
    if (
      row.endsAt &&
      effectivePermitStatus(
        { status: row.status, endsAt: row.endsAt.getTime() },
        this.ctx.now(),
      ) === "expired"
    )
      throw new PermitExpiredError();
  }

  assertVersion(row: PermitRow, version: number): void {
    if (row.version !== version) throw new StalePermitError();
  }

  guard(row: PermitRow): Statement {
    return this.ctx.db
      .select({
        ok: sql<number>`case when ${permit.version} = ${row.version} and ${permit.status} = ${row.status} then 1 else json('permit changed') end`,
      })
      .from(permit)
      .where(eq(permit.id, row.id));
  }

  /** The row update of a change, with the version bump (T-105). */
  moved(
    loaded: Pick<Loaded, "row">,
    principal: Principal | null,
    next: Partial<PermitRow>,
  ): { updated: PermitRow; statements: Statement[] } {
    const { row } = loaded;
    const now = new Date(this.ctx.now());
    const by = principal?.userId ?? null;
    const updated: PermitRow = {
      ...row,
      ...next,
      version: row.version + 1,
      updatedAt: now,
      updatedBy: by,
    };
    return {
      updated,
      statements: [
        this.guard(row),
        this.ctx.db
          .update(permit)
          .set({
            ...next,
            searchKey: normalizeSearchText(updated.description),
            version: updated.version,
            updatedAt: now,
            updatedBy: by,
          })
          .where(and(eq(permit.id, row.id), eq(permit.version, row.version))),
      ],
    };
  }

  /** Commits a batch led by `guard`; a failed guard becomes a transition or conflict error. */
  async commitGuarded(
    row: PermitRow,
    statements: Statement[],
    onGuard: "transition" | "conflict" = "transition",
  ): Promise<void> {
    try {
      await new UnitOfWork(this.ctx.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (text.includes("read-only")) throw new PermitLockedError();
      if (text.includes("UNIQUE") && text.includes("permit_approval"))
        throw new PermitTransitionError(row.status);
      if (!text.includes(GUARD)) throw error;
      if (onGuard === "conflict") throw new StalePermitError();
      const current = await this.ctx.db
        .select({ status: permit.status })
        .from(permit)
        .where(eq(permit.id, row.id))
        .get();
      throw new PermitTransitionError(current?.status ?? row.status);
    }
  }

  // ---- Roles and signers (O-213) ---------------------------------------------------------

  /** The roles a user holds on a project (company-wide roles count, O-45). */
  async userRoles(
    userId: string,
    companyId: string,
    projectId: string,
  ): Promise<Set<string>> {
    const roles = new Set<string>();
    for (const row of await this.ctx.resolver.activeRoles(userId)) {
      if (row.companyId !== companyId) continue;
      if (row.scopeLevel === "company" && isCompanyWideRole(row.roleCode))
        roles.add(row.roleCode);
      if (row.scopeLevel === "project" && row.projectId === projectId)
        roles.add(row.roleCode);
    }
    return roles;
  }

  approvalRows(permitId: string): Promise<PermitApprovalRow[]> {
    return this.ctx.db
      .select()
      .from(permitApproval)
      .where(eq(permitApproval.permitId, permitId))
      .orderBy(asc(permitApproval.decidedAt))
      .all();
  }

  /** Users who signed a step of this round other than `stepIndex`. */
  otherSigners(
    approvals: readonly PermitApprovalRow[],
    round: number,
    stepIndex: number,
  ): Set<string> {
    return new Set(
      approvals
        .filter(
          (a) =>
            a.round === round &&
            a.voidedAt === null &&
            a.decision === "approved" &&
            a.stepIndex !== stepIndex,
        )
        .map((a) => a.decidedBy),
    );
  }

  /** O-213: may this user sign the permit's current step now? */
  async signerFacts(
    loaded: Pick<Loaded, "row" | "access" | "content">,
    approvals?: readonly PermitApprovalRow[],
  ): Promise<{ signer: boolean; block: "not_eligible" | "excluded" | null }> {
    const { row, access, content } = loaded;
    if (
      row.status !== "pending" ||
      row.cancelledAt !== null ||
      row.rejectedAt !== null ||
      !access.approve
    )
      return { signer: false, block: null };
    const step = content.steps[row.currentStep];
    if (!step) return { signer: false, block: null };
    const roles = await this.userRoles(
      access.userId,
      row.companyId,
      row.projectId,
    );
    if (!step.roles.some((r) => roles.has(r)))
      return { signer: false, block: "not_eligible" };
    const others = this.otherSigners(
      approvals ?? (await this.approvalRows(row.id)),
      row.round,
      row.currentStep,
    );
    if (access.requester || access.personInCharge || others.has(access.userId))
      return { signer: false, block: "excluded" };
    return { signer: true, block: null };
  }

  /** O-213, O-226: users who may sign the step, without the excluded people. */
  async eligibleSigners(
    row: PermitRow,
    content: PermitTemplateContent,
    stepIndex: number,
    approvals?: readonly PermitApprovalRow[],
  ): Promise<string[]> {
    const step = content.steps[stepIndex];
    if (!step) return [];
    const holders = await this.ctx.audience.projectPermissionHolders(
      row.companyId,
      row.projectId,
      "projects.permits.approve",
      this.ctx.resolver,
    );
    const others = this.otherSigners(
      approvals ?? (await this.approvalRows(row.id)),
      row.round,
      stepIndex,
    );
    const result: string[] = [];
    for (const userId of holders) {
      if (
        userId === row.requesterId ||
        userId === row.personInChargeId ||
        others.has(userId)
      )
        continue;
      const roles = await this.userRoles(userId, row.companyId, row.projectId);
      if (step.roles.some((r) => roles.has(r))) result.push(userId);
    }
    return result;
  }

  // ---- People, names, places -------------------------------------------------------------

  async people(
    ids: readonly (string | null | undefined)[],
  ): Promise<Map<string, PermitPersonRefDto>> {
    const summaries = await userSummaries(
      this.ctx.db,
      ids.filter((id): id is string => typeof id === "string"),
    );
    return new Map(
      [...summaries].map(([id, s]) => [id, { id, name: s.fullName }]),
    );
  }

  private async placeNames(
    companyId: string,
    rows: readonly PermitRow[],
  ): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (const projectId of new Set(rows.map((r) => r.projectId))) {
      const ids = new Set<string>();
      for (const r of rows.filter((x) => x.projectId === projectId)) {
        const place = placeOf(r);
        if (place) ids.add(place);
        if (r.areaId) ids.add(r.areaId);
      }
      if (ids.size === 0) continue;
      const resolved = await this.ctx.places.resolveMany(companyId, projectId, [
        ...ids,
      ]);
      for (const [id, place] of resolved)
        result.set(id, place.names.join(" › "));
    }
    return result;
  }

  async summaries(
    tenant: Pick<TenantCompany, "id">,
    rows: readonly PermitRow[],
    projects: ReadonlyMap<string, PermitProject>,
    options: {
      noEligibleApprover?: (
        row: PermitRow,
        content: PermitTemplateContent,
      ) => Promise<boolean>;
    } = {},
  ): Promise<PermitSummaryDto[]> {
    if (rows.length === 0) return [];
    const now = this.ctx.now();
    const templateIds = [...new Set(rows.map((r) => r.templateId))];
    const versionIds = [...new Set(rows.map((r) => r.templateVersionId))];
    const [templates, versions, people, places] = await Promise.all([
      this.ctx.db
        .select()
        .from(permitTemplate)
        .where(inArray(permitTemplate.id, templateIds))
        .all(),
      this.ctx.db
        .select()
        .from(permitTemplateVersion)
        .where(inArray(permitTemplateVersion.id, versionIds))
        .all(),
      this.people(rows.flatMap((r) => [r.requesterId, r.personInChargeId])),
      this.placeNames(tenant.id, rows),
    ]);
    const templateById = new Map(templates.map((t) => [t.id, t]));
    const versionById = new Map(versions.map((v) => [v.id, v]));
    const result: PermitSummaryDto[] = [];
    for (const row of rows) {
      const template = templateById.get(row.templateId);
      const version = versionById.get(row.templateVersionId);
      if (!template || !version) continue;
      const code = projects.get(row.projectId)?.code ?? "";
      const placeId = placeOf(row);
      const endsAt = row.endsAt?.getTime() ?? null;
      const effective =
        endsAt === null
          ? row.status
          : effectivePermitStatus({ status: row.status, endsAt }, now);
      const step =
        row.status === "pending"
          ? version.content.steps[row.currentStep]
          : undefined;
      result.push({
        id: row.id,
        projectId: row.projectId,
        projectCode: code,
        number: row.number,
        reference: permitReference(code, row.number),
        templateId: row.templateId,
        templateName: { en: template.nameEn, ar: template.nameAr },
        category: row.category,
        description: row.description,
        areaId: row.areaId,
        placeName: placeId ? (places.get(placeId) ?? null) : null,
        startsAt: row.startsAt?.getTime() ?? null,
        endsAt,
        originalEndsAt: row.originalEndsAt?.getTime() ?? null,
        status: row.status,
        effectiveStatus:
          row.cancelledAt !== null || row.rejectedAt !== null
            ? row.status
            : effective,
        inForce:
          endsAt !== null &&
          row.cancelledAt === null &&
          isPermitInForce(
            { status: row.status, endsAt, suspended: row.suspended },
            now,
          ),
        suspended: row.suspended,
        cancelled: row.cancelledAt !== null,
        rejected: row.rejectedAt !== null,
        closureRequested:
          row.closureRequestedAt !== null && row.status === "active",
        underReview: row.status === "pending" && row.reviewStartedAt !== null,
        currentStep: row.currentStep,
        stepCount: version.content.steps.length,
        stepName: step ? step.name : null,
        requester: people.get(row.requesterId) ?? null,
        personInCharge: row.personInChargeId
          ? (people.get(row.personInChargeId) ?? null)
          : null,
        expiredAt:
          row.expiredAt?.getTime() ??
          (effective === "expired" && row.status !== "expired" ? endsAt : null),
        closedAt: row.closedAt?.getTime() ?? null,
        riskAssessmentAttention: row.riskAssessmentAttention,
        noEligibleApprover:
          options.noEligibleApprover &&
          row.status === "pending" &&
          row.cancelledAt === null &&
          row.rejectedAt === null
            ? await options.noEligibleApprover(row, version.content)
            : false,
        updatedAt: row.updatedAt.getTime(),
        version: row.version,
      });
    }
    return result;
  }

  // ---- Child rows --------------------------------------------------------------------------

  crewRows(permitId: string): Promise<PermitCrewRow[]> {
    return this.ctx.db
      .select()
      .from(permitCrew)
      .where(eq(permitCrew.permitId, permitId))
      .orderBy(asc(permitCrew.position))
      .all();
  }

  linkRows(permitId: string): Promise<PermitRiskAssessmentRow[]> {
    return this.ctx.db
      .select()
      .from(permitRiskAssessment)
      .where(eq(permitRiskAssessment.permitId, permitId))
      .orderBy(asc(permitRiskAssessment.position))
      .all();
  }

  checkRows(permitId: string): Promise<PermitCheckRow[]> {
    return this.ctx.db
      .select()
      .from(permitCheck)
      .where(eq(permitCheck.permitId, permitId))
      .orderBy(asc(permitCheck.answeredAt))
      .all();
  }

  fileRows(permitId: string): Promise<PermitFileRow[]> {
    return this.ctx.db
      .select()
      .from(permitFile)
      .where(
        and(eq(permitFile.permitId, permitId), isNull(permitFile.removedAt)),
      )
      .orderBy(asc(permitFile.createdAt))
      .all();
  }

  /** The conditions of this round's approvals (O-215). */
  conditionsOf(
    row: PermitRow,
    approvals: readonly PermitApprovalRow[],
  ): PermitConditionDto[] {
    return approvals
      .filter(
        (a) =>
          a.round === row.round &&
          a.voidedAt === null &&
          a.decision === "approved",
      )
      .flatMap((a) => a.conditions);
  }

  private async crewDtos(
    tenant: TenantCompany,
    row: PermitRow,
    crew: readonly PermitCrewRow[],
  ): Promise<PermitCrewDto[]> {
    const workforce = new WorkforceDirectory(this.ctx.db);
    const day = zonedIsoDate(
      row.startsAt?.getTime() ?? this.ctx.now(),
      tenant.timeZone,
    );
    const result: PermitCrewDto[] = [];
    for (const member of crew) {
      const warnings: PermitCrewWarning[] = [];
      if (member.workforceMemberId) {
        const availability = await workforce.availability(
          tenant.id,
          member.workforceMemberId,
          row.projectId,
          day,
        );
        if (!availability || availability.assignmentId === null)
          warnings.push("not_assigned");
        if (
          availability &&
          (availability.member.status !== "active" ||
            availability.member.archived)
        )
          warnings.push("inactive");
        if (
          availability &&
          (availability.compliance.expired > 0 ||
            availability.medical.expiryState === "expired")
        )
          warnings.push("document_expired");
      }
      result.push({
        id: member.id,
        workforceMemberId: member.workforceMemberId,
        name: member.name,
        company: member.company,
        warnings,
      });
    }
    return result;
  }

  async linkDtos(
    companyId: string,
    today: string,
    links: readonly PermitRiskAssessmentRow[],
  ): Promise<PermitRiskAssessmentDto[]> {
    const directory = new RiskAssessmentDirectory(
      this.ctx.db,
      this.ctx.resolver,
    );
    const result: PermitRiskAssessmentDto[] = [];
    for (const link of links) {
      const found = await directory.describe(companyId, link.revisionId);
      if (!found) continue;
      const problem =
        found.status === "superseded"
          ? ("superseded" as const)
          : found.retired
            ? ("retired" as const)
            : found.reviewDueOn !== null && found.reviewDueOn < today
              ? ("review_overdue" as const)
              : found.status !== "approved"
                ? ("superseded" as const)
                : null;
      result.push({
        revisionId: found.id,
        seriesId: found.seriesId,
        reference: found.reference,
        title: found.title,
        highestResidual: found.highestResidual,
        reviewDueOn: found.reviewDueOn,
        usable: problem === null,
        problem,
      });
    }
    return result;
  }

  private async fileDtos(
    loaded: Loaded,
    links: readonly PermitFileRow[],
  ): Promise<PermitFileDto[]> {
    if (links.length === 0) return [];
    const files = await this.ctx.db
      .select()
      .from(fileTable)
      .where(
        inArray(
          fileTable.id,
          links.map((l) => l.fileId),
        ),
      )
      .all();
    const byId = new Map(files.map((f) => [f.id, f]));
    const uploaders = await this.people(links.map((l) => l.createdBy));
    const removable =
      loaded.row.status === "draft" &&
      loaded.row.cancelledAt === null &&
      loaded.access.editor &&
      !loaded.access.archived;
    return links.flatMap((link) => {
      const found = byId.get(link.fileId);
      if (!found) return [];
      return [
        {
          id: link.id,
          fileId: link.fileId,
          slot: link.slot,
          fileName: found.fileName,
          contentType: found.contentType,
          sizeBytes: found.sizeBytes,
          uploadedBy: uploaders.get(link.createdBy) ?? null,
          uploadedAt: link.createdAt.getTime(),
          canRemove: removable,
        },
      ];
    });
  }

  /** T-108 request readiness from stored rows. */
  async requestReadiness(
    loaded: Pick<Loaded, "row" | "content">,
  ): Promise<PermitReadinessIssue[]> {
    const { row, content } = loaded;
    const [crew, links, checks, files] = await Promise.all([
      this.crewRows(row.id),
      this.linkRows(row.id),
      this.checkRows(row.id),
      this.fileRows(row.id),
    ]);
    return permitReadiness({
      content,
      stage: "request",
      answers: answersOf(checks, "request"),
      now: this.ctx.now(),
      request: {
        areaId: row.areaId,
        description: row.description,
        personInChargeId: row.personInChargeId,
        startsAt: row.startsAt?.getTime() ?? null,
        endsAt: row.endsAt?.getTime() ?? null,
        fieldValues: row.fieldValues,
        crewCount: crew.length,
        riskAssessmentCount: links.length,
        filledSlots: [...new Set(files.map((f) => f.slot))],
      },
    });
  }

  // ---- DTO -------------------------------------------------------------------------------

  async toDto(tenant: TenantCompany, loaded: Loaded): Promise<PermitDto> {
    const { row, project, access, content, template } = loaded;
    const today = this.ctx.today(tenant);
    const [crew, links, checks, files, approvals, extensions, suspensions] =
      await Promise.all([
        this.crewRows(row.id),
        this.linkRows(row.id),
        this.checkRows(row.id),
        this.fileRows(row.id),
        this.approvalRows(row.id),
        this.ctx.db
          .select()
          .from(permitExtension)
          .where(eq(permitExtension.permitId, row.id))
          .orderBy(asc(permitExtension.extendedAt))
          .all(),
        this.ctx.db
          .select()
          .from(permitSuspension)
          .where(eq(permitSuspension.permitId, row.id))
          .orderBy(asc(permitSuspension.suspendedAt))
          .all(),
      ]);
    const signer = await this.signerFacts(loaded, approvals);
    const noEligible =
      row.status === "pending" &&
      row.cancelledAt === null &&
      row.rejectedAt === null &&
      access.manage
        ? (await this.eligibleSigners(row, content, row.currentStep, approvals))
            .length === 0
        : false;
    const [summary] = await this.summaries(
      tenant,
      [row],
      new Map([[project.id, project]]),
      {
        noEligibleApprover: () => Promise.resolve(noEligible),
      },
    );
    if (!summary) throw new NotFoundError();
    const people = await this.people([
      row.reviewStartedBy,
      row.changesRequestedBy,
      row.activatedBy,
      row.closedBy,
      ...checks.map((c) => c.answeredBy),
      ...approvals.map((a) => a.decidedBy),
      ...extensions.map((e) => e.extendedBy),
      ...suspensions.flatMap((s) => [s.suspendedBy, s.resumedBy]),
    ]);
    const person = (id: string | null) =>
      id ? (people.get(id) ?? null) : null;
    const actions = await new ActionDirectory(
      this.ctx.db,
      this.ctx.resolver,
    ).actionsForSource(row.companyId, "permit", [row.id]);
    const currentVersion = template.publishedVersionId
      ? await this.ctx.db
          .select({ versionNo: permitTemplateVersion.versionNo })
          .from(permitTemplateVersion)
          .where(eq(permitTemplateVersion.id, template.publishedVersionId))
          .get()
      : undefined;
    const effective = summary.effectiveStatus;
    const open = !access.archived;
    const draft = row.status === "draft" && row.cancelledAt === null;
    const live =
      (row.status === "approved" || row.status === "active") &&
      effective !== "expired" &&
      row.cancelledAt === null;
    const transitions: PermitTransition[] = open
      ? allowedPermitTransitions(effective, {
          editor: access.editor,
          requester: access.requester,
          personInCharge: access.personInCharge,
          manage: access.manage,
          signer: signer.signer,
          approve: access.approve,
          control: access.control,
          reviewStarted: row.reviewStartedAt !== null,
          cancelled: row.cancelledAt !== null,
          rejected: row.rejectedAt !== null,
          suspended: row.suspended,
          closureRequested: row.closureRequestedAt !== null,
        }).filter((t) =>
          t === "close" && effective === "expired"
            ? row.activatedAt !== null
            : true,
        )
      : [];
    const linkDtos = await this.linkDtos(row.companyId, today, links);
    const accessDto: PermitAccessDto = {
      requester: access.requester,
      personInCharge: access.personInCharge,
      editor: access.editor,
      request: access.request,
      approve: access.approve,
      control: access.control,
      manage: access.manage,
      signer: signer.signer,
      signerBlock: signer.block,
    };
    return {
      ...summary,
      templateVersionId: row.templateVersionId,
      templateVersionNo: loaded.version.versionNo,
      currentTemplateVersionNo: currentVersion?.versionNo ?? null,
      content,
      locationId: row.locationId,
      workZoneId: row.workZoneId,
      contractor: row.contractor,
      equipment: row.equipment,
      fieldValues: row.fieldValues,
      round: row.round,
      crew: await this.crewDtos(tenant, row, crew),
      riskAssessments: linkDtos,
      checks: checks.map((c): PermitCheckDto => ({
        occasion: c.occasion,
        key: c.itemKey,
        answer: c.answer,
        reading: c.reading,
        note: c.note,
        passed: c.passed,
        by: person(c.answeredBy),
        at: c.answeredAt.getTime(),
      })),
      approvals: approvals.map((a): PermitApprovalDto => ({
        id: a.id,
        stepKey: a.stepKey,
        stepIndex: a.stepIndex,
        round: a.round,
        decision: a.decision,
        comment: a.comment,
        conditions: a.conditions,
        by: person(a.decidedBy),
        at: a.decidedAt.getTime(),
        voided: a.voidedAt !== null,
      })),
      conditions: this.conditionsOf(row, approvals),
      extensions: extensions.map((e) => ({
        id: e.id,
        fromEndsAt: e.fromEndsAt.getTime(),
        toEndsAt: e.toEndsAt.getTime(),
        reason: e.reason,
        by: person(e.extendedBy),
        at: e.extendedAt.getTime(),
      })),
      suspensions: suspensions.map((s) => ({
        id: s.id,
        reason: s.reason,
        suspendedAt: s.suspendedAt.getTime(),
        suspendedBy: person(s.suspendedBy),
        resumedAt: s.resumedAt?.getTime() ?? null,
        resumedBy: person(s.resumedBy),
        resumeNote: s.resumeNote,
      })),
      files: await this.fileDtos(loaded, files),
      actions: actions.map((a): PermitActionDto => ({
        id: a.id,
        reference: `${project.code}-ACT-${String(a.number).padStart(4, "0")}`,
        status: a.status,
        voided: a.voided,
      })),
      readiness: draft ? await this.requestReadiness(loaded) : [],
      submittedAt: row.submittedAt?.getTime() ?? null,
      reviewStartedBy: person(row.reviewStartedBy),
      changesRequested:
        row.status === "draft" &&
        row.changesRequestedAt &&
        row.changesRequestedReason
          ? {
              by: person(row.changesRequestedBy),
              at: row.changesRequestedAt.getTime(),
              reason: row.changesRequestedReason,
            }
          : null,
      rejectedReason: row.rejectedReason,
      cancelReason: row.cancelReason,
      approvedAt: row.approvedAt?.getTime() ?? null,
      activatedAt: row.activatedAt?.getTime() ?? null,
      activatedBy: person(row.activatedBy),
      closureRequestNote: row.closureRequestNote,
      closedBy: person(row.closedBy),
      closingNote: row.closingNote,
      copiedFrom: row.copiedFromId,
      createdAt: row.createdAt.getTime(),
      extensionCount: row.extensionCount,
      access: accessDto,
      transitions,
      canEdit: draft && access.editor && open,
      canEditCrew:
        open &&
        (draft
          ? access.editor
          : live && (access.personInCharge || access.control)),
      canAddFiles:
        open &&
        (draft
          ? access.editor
          : live && (access.personInCharge || access.control)),
      canRelink:
        open &&
        row.status === "approved" &&
        row.cancelledAt === null &&
        effective !== "expired" &&
        linkDtos.some((l) => !l.usable) &&
        (access.requester || access.personInCharge || access.manage),
      canComment: !this.commentTarget(loaded).locked,
      canRaiseActions:
        open &&
        ["active", "expired", "closed"].includes(effective) &&
        row.activatedAt !== null &&
        access.granted.has("projects.actions.create"),
      accepting: WORKING_STATUSES.includes(project.status),
    };
  }

  async detail(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
  ): Promise<PermitDto> {
    return this.toDto(tenant, await this.load(tenant, project, principal, id));
  }

  // ---- Register, board, My permits (PLT-36, O-230) ---------------------------------------

  /** T-111 in SQL: the same rule as `mayViewPermit`. */
  visibilityCondition(
    userId: string,
    granted: ReadonlySet<string>,
  ): SQL | undefined {
    return permitVisibility(userId, granted);
  }

  private notFinal(): SQL {
    return and(
      isNull(permit.cancelledAt),
      isNull(permit.rejectedAt),
      ne(permit.status, "closed"),
    ) as SQL;
  }

  async counts(
    tenant: TenantCompany,
    project: PermitProject,
    visibility: SQL | undefined,
  ): Promise<PermitCountsDto> {
    const now = this.ctx.now();
    const soon = now + PERMIT_LIMITS.expiringWindowMinutes * MINUTE_MS;
    const dayStart = zonedDayStart(this.ctx.today(tenant), tenant.timeZone);
    const row = await this.ctx.db
      .select({
        inForce: sql<number>`sum(case when ${permit.status} = 'active' and ${permit.suspended} = 0 and ${permit.endsAt} > ${now} then 1 else 0 end)`,
        suspended: sql<number>`sum(case when ${permit.status} = 'active' and ${permit.suspended} = 1 and ${permit.endsAt} > ${now} then 1 else 0 end)`,
        pending: sql<number>`sum(case when ${permit.status} = 'pending' and ${permit.rejectedAt} is null then 1 else 0 end)`,
        approved: sql<number>`sum(case when ${permit.status} = 'approved' and ${permit.endsAt} > ${now} then 1 else 0 end)`,
        expiring: sql<number>`sum(case when ${permit.status} = 'active' and ${permit.endsAt} > ${now} and ${permit.endsAt} <= ${soon} then 1 else 0 end)`,
        expiredOpen: sql<number>`sum(case when ${permit.activatedAt} is not null and (${permit.status} = 'expired' or (${permit.status} = 'active' and ${permit.endsAt} <= ${now})) then 1 else 0 end)`,
        closedToday: sql<number>`sum(case when ${permit.status} = 'closed' and ${permit.closedAt} >= ${dayStart} then 1 else 0 end)`,
        draft: sql<number>`sum(case when ${permit.status} = 'draft' then 1 else 0 end)`,
      })
      .from(permit)
      .where(
        and(
          eq(permit.companyId, tenant.id),
          eq(permit.projectId, project.id),
          isNull(permit.cancelledAt),
          isNull(permit.rejectedAt),
          visibility,
        ),
      )
      .get();
    return {
      inForce: row?.inForce ?? 0,
      suspended: row?.suspended ?? 0,
      pending: row?.pending ?? 0,
      approved: row?.approved ?? 0,
      expiring: row?.expiring ?? 0,
      expiredOpen: row?.expiredOpen ?? 0,
      closedToday: row?.closedToday ?? 0,
      draft: row?.draft ?? 0,
    };
  }

  async list(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    query: PermitListQuery,
  ): Promise<PermitPageDto> {
    const granted = await this.ctx.projectPermissions(
      principal.userId,
      tenant.id,
      project.id,
    );
    const visibility = this.visibilityCondition(principal.userId, granted);
    const now = this.ctx.now();
    const conditions: (SQL | undefined)[] = [
      eq(permit.companyId, tenant.id),
      eq(permit.projectId, project.id),
      visibility,
    ];
    if (!query.all && !query.filter) {
      const recent = now - PERMIT_LIMITS.recentDays * DAY_MS;
      conditions.push(
        isNull(permit.cancelledAt),
        isNull(permit.rejectedAt),
        or(
          inArray(permit.status, ["draft", "pending", "approved", "active"]),
          and(
            eq(permit.status, "closed"),
            sql`${permit.closedAt} >= ${recent}`,
          ),
          and(
            eq(permit.status, "expired"),
            or(
              isNotNull(permit.activatedAt),
              sql`${permit.expiredAt} >= ${recent}`,
            ),
          ),
        ),
      );
    }
    const soon = now + PERMIT_LIMITS.expiringWindowMinutes * MINUTE_MS;
    switch (query.filter) {
      case "in_force":
        conditions.push(
          eq(permit.status, "active"),
          eq(permit.suspended, false),
          sql`${permit.endsAt} > ${now}`,
        );
        break;
      case "suspended":
        conditions.push(
          eq(permit.status, "active"),
          eq(permit.suspended, true),
          sql`${permit.endsAt} > ${now}`,
        );
        break;
      case "pending":
        conditions.push(
          eq(permit.status, "pending"),
          isNull(permit.cancelledAt),
          isNull(permit.rejectedAt),
        );
        break;
      case "approved":
        conditions.push(
          eq(permit.status, "approved"),
          isNull(permit.cancelledAt),
          sql`${permit.endsAt} > ${now}`,
        );
        break;
      case "expiring":
        conditions.push(
          eq(permit.status, "active"),
          sql`${permit.endsAt} > ${now}`,
          sql`${permit.endsAt} <= ${soon}`,
        );
        break;
      case "expired_open":
        conditions.push(
          isNotNull(permit.activatedAt),
          or(
            eq(permit.status, "expired"),
            and(eq(permit.status, "active"), sql`${permit.endsAt} <= ${now}`),
          ),
        );
        break;
      case "closed_today":
        conditions.push(
          eq(permit.status, "closed"),
          sql`${permit.closedAt} >= ${zonedDayStart(this.ctx.today(tenant), tenant.timeZone)}`,
        );
        break;
      case "draft":
        conditions.push(eq(permit.status, "draft"), isNull(permit.cancelledAt));
        break;
      default:
        break;
    }
    if (query.category) conditions.push(eq(permit.category, query.category));
    if (query.template) conditions.push(eq(permit.templateId, query.template));
    if (query.place)
      conditions.push(
        or(
          eq(permit.areaId, query.place),
          eq(permit.locationId, query.place),
          eq(permit.workZoneId, query.place),
        ),
      );
    if (query.date) {
      const from = zonedDayStart(query.date, tenant.timeZone);
      conditions.push(
        sql`${permit.startsAt} < ${from + DAY_MS}`,
        sql`${permit.endsAt} > ${from}`,
      );
    }
    // US-080: the working window touches the days, as `date` does for one day.
    if (query.from)
      conditions.push(
        sql`${permit.endsAt} > ${zonedDayStart(query.from, tenant.timeZone)}`,
      );
    if (query.to)
      conditions.push(
        sql`${permit.startsAt} < ${zonedDayStart(addIsoDays(query.to, 1), tenant.timeZone)}`,
      );
    if (query.mine)
      conditions.push(
        or(
          eq(permit.requesterId, principal.userId),
          eq(permit.personInChargeId, principal.userId),
        ),
      );
    if (query.search) {
      const number = recordNumberFor("permit", query.search);
      const text = searchCondition(permit.searchKey, query.search);
      conditions.push(
        number !== null ? or(eq(permit.number, number), text) : text,
      );
    }
    const where = and(...conditions);
    const [rows, total] = await Promise.all([
      this.ctx.db
        .select()
        .from(permit)
        .where(where)
        .orderBy(
          sql`case ${permit.status} when 'active' then 0 when 'pending' then 1 when 'approved' then 2 when 'draft' then 3 when 'expired' then 4 else 5 end`,
          desc(permit.number),
        )
        .limit(query.limit)
        .offset(query.offset)
        .all(),
      this.ctx.db
        .select({ n: sql<number>`count(*)` })
        .from(permit)
        .where(where)
        .get(),
    ]);
    const manage = granted.has("projects.permits.manage");
    return {
      items: await this.summaries(
        tenant,
        rows,
        new Map([[project.id, project]]),
        {
          noEligibleApprover: manage
            ? async (row, content) =>
                (await this.eligibleSigners(row, content, row.currentStep))
                  .length === 0
            : undefined,
        },
      ),
      total: total?.n ?? 0,
      counts: await this.counts(tenant, project, visibility),
      canRequest:
        PLANNING_STATUSES.includes(project.status) &&
        granted.has("projects.permits.request"),
    };
  }

  /** O-230: permits in force now and suspended ones, grouped by Area. */
  async board(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
  ): Promise<PermitBoardDto> {
    const granted = await this.ctx.projectPermissions(
      principal.userId,
      tenant.id,
      project.id,
    );
    const now = this.ctx.now();
    const rows = await this.ctx.db
      .select()
      .from(permit)
      .where(
        and(
          eq(permit.companyId, tenant.id),
          eq(permit.projectId, project.id),
          eq(permit.status, "active"),
          sql`${permit.endsAt} > ${now}`,
          this.visibilityCondition(principal.userId, granted),
        ),
      )
      .orderBy(asc(permit.endsAt))
      .all();
    const items = await this.summaries(
      tenant,
      rows,
      new Map([[project.id, project]]),
    );
    const areaIds = [
      ...new Set(rows.flatMap((r) => (r.areaId ? [r.areaId] : []))),
    ];
    const areas = await this.ctx.places.resolveMany(
      tenant.id,
      project.id,
      areaIds,
    );
    const groups = new Map<string, PermitBoardDto["areas"][number]>();
    for (const item of items) {
      const key = item.areaId ?? "";
      const group = groups.get(key) ?? {
        areaId: item.areaId,
        areaName: item.areaId
          ? (areas.get(item.areaId)?.names.join(" › ") ?? null)
          : null,
        permits: [],
      };
      group.permits.push(item);
      groups.set(key, group);
    }
    return {
      areas: [...groups.values()].sort((a, b) =>
        (a.areaName ?? "").localeCompare(b.areaName ?? ""),
      ),
    };
  }

  async mine(
    tenant: TenantCompany,
    principal: Principal,
    query: MyPermitsQuery,
    projects: (ids: readonly string[]) => Promise<Map<string, PermitProject>>,
  ): Promise<MyPermitsPageDto> {
    const scope = async (permission: string): Promise<SQL> => {
      const access = await this.ctx.resolver.projectAccess(
        principal.userId,
        tenant.id,
        permission,
      );
      if (access.allProjects) return sql`1`;
      return access.projectIds.length > 0
        ? (inArray(permit.projectId, access.projectIds) as SQL)
        : sql`0`;
    };
    const [approveScope, controlScope] = await Promise.all([
      scope("projects.permits.approve"),
      scope("projects.permits.control"),
    ]);
    const me = principal.userId;
    const now = this.ctx.now();
    const conditionsFor = (tab: MyPermitTab) => {
      const common = eq(permit.companyId, tenant.id);
      switch (tab) {
        case "mine":
          return and(
            common,
            this.notFinal(),
            or(eq(permit.requesterId, me), eq(permit.personInChargeId, me)),
          );
        case "to_approve":
          return and(
            common,
            eq(permit.status, "pending"),
            isNull(permit.cancelledAt),
            isNull(permit.rejectedAt),
            approveScope,
            ne(permit.requesterId, me),
            sql`coalesce(${permit.personInChargeId}, '') <> ${me}`,
          );
        case "to_control":
          return and(
            common,
            controlScope,
            isNull(permit.cancelledAt),
            or(
              and(
                eq(permit.status, "approved"),
                sql`${permit.endsAt} > ${now}`,
              ),
              eq(permit.status, "active"),
              and(eq(permit.status, "expired"), isNotNull(permit.activatedAt)),
            ),
          );
      }
    };
    // "To approve" depends on the step's roles (O-213): filtered here, not in SQL.
    const approvable = async (rows: PermitRow[]): Promise<PermitRow[]> => {
      const result: PermitRow[] = [];
      for (const row of rows) {
        const { version } = await this.templateAndVersion(row);
        const granted = await this.ctx.projectPermissions(
          me,
          row.companyId,
          row.projectId,
        );
        const facts = await this.signerFacts({
          row,
          access: permitAccess(me, granted, row, false),
          content: version.content,
        });
        if (facts.signer) result.push(row);
      }
      return result;
    };
    const fetch = (tab: MyPermitTab, limit: number) =>
      this.ctx.db
        .select()
        .from(permit)
        .where(conditionsFor(tab))
        .orderBy(
          tab === "to_control" ? asc(permit.endsAt) : desc(permit.updatedAt),
        )
        .limit(limit)
        .all();
    const count = async (tab: MyPermitTab) =>
      tab === "to_approve"
        ? (await approvable(await fetch(tab, 200))).length
        : ((
            await this.ctx.db
              .select({ n: sql<number>`count(*)` })
              .from(permit)
              .where(conditionsFor(tab))
              .get()
          )?.n ?? 0);
    let rows =
      query.tab === "to_approve"
        ? (await approvable(await fetch("to_approve", 200))).slice(
            query.offset,
            query.offset + query.limit,
          )
        : await this.ctx.db
            .select()
            .from(permit)
            .where(conditionsFor(query.tab))
            .orderBy(
              query.tab === "to_control"
                ? asc(permit.endsAt)
                : desc(permit.updatedAt),
            )
            .limit(query.limit)
            .offset(query.offset)
            .all();
    const [mineCount, toApprove, toControl] = await Promise.all([
      count("mine"),
      count("to_approve"),
      count("to_control"),
    ]);
    const projectMap = await projects([
      ...new Set(rows.map((r) => r.projectId)),
    ]);
    rows = rows.filter((r) => projectMap.has(r.projectId));
    const counts = {
      mine: mineCount,
      to_approve: toApprove,
      to_control: toControl,
    };
    return {
      items: await this.summaries(tenant, rows, projectMap),
      total: counts[query.tab],
      counts,
    };
  }

  /** O-231: other permits of the same Area approved or in force whose windows overlap. */
  async nearby(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
  ): Promise<PermitNearbyDto> {
    const { row } = await this.load(tenant, project, principal, id);
    if (!row.areaId) return { items: [] };
    const now = this.ctx.now();
    const from = row.startsAt?.getTime() ?? now;
    const to =
      row.endsAt?.getTime() ??
      now + PERMIT_LIMITS.maxHoursDefault * 60 * MINUTE_MS;
    const rows = await this.ctx.db
      .select()
      .from(permit)
      .where(
        and(
          eq(permit.companyId, tenant.id),
          eq(permit.projectId, project.id),
          eq(permit.areaId, row.areaId),
          ne(permit.id, row.id),
          inArray(permit.status, ["approved", "active"]),
          isNull(permit.cancelledAt),
          sql`${permit.endsAt} > ${Math.max(now, from)}`,
          sql`${permit.startsAt} < ${to}`,
        ),
      )
      .orderBy(asc(permit.startsAt))
      .limit(20)
      .all();
    return {
      items: await this.summaries(
        tenant,
        rows,
        new Map([[project.id, project]]),
      ),
    };
  }

  /** US-048: approved, usable risk assessments of the project for the picker. */
  async riskAssessmentOptions(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    search: string | undefined,
  ): Promise<PermitRiskAssessmentOptionDto[]> {
    const granted = await this.ctx.projectPermissions(
      principal.userId,
      tenant.id,
      project.id,
    );
    if (
      !granted.has("projects.permits.request") &&
      !granted.has("projects.permits.manage")
    )
      throw new ForbiddenError();
    const today = this.ctx.today(tenant);
    const found = await new RiskAssessmentDirectory(
      this.ctx.db,
      this.ctx.resolver,
    ).listApprovedForProject(tenant.id, project.id, {
      query: search,
      limit: 50,
    });
    return found
      .filter(
        (d) => !d.retired && (d.reviewDueOn === null || d.reviewDueOn >= today),
      )
      .map((d) => ({
        revisionId: d.id,
        reference: d.reference,
        title: d.title,
        highestResidual: d.highestResidual,
        reviewDueOn: d.reviewDueOn,
      }));
  }

  // ---- Create and copy (US-048) ----------------------------------------------------------

  async create(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    input: { templateId: string } | { copyFrom: string },
  ): Promise<PermitDto> {
    this.assertPlanning(project);
    const granted = await this.ctx.projectPermissions(
      principal.userId,
      tenant.id,
      project.id,
    );
    if (!granted.has("projects.permits.request")) throw new ForbiddenError();
    await this.templates.ensureSeeded(tenant.id);
    let source: Loaded | null = null;
    const templateId = "templateId" in input ? input.templateId : null;
    if ("copyFrom" in input)
      source = await this.load(tenant, project, principal, input.copyFrom);
    const template = await this.templates.findTemplate(
      tenant.id,
      templateId ?? source?.row.templateId ?? "",
    );
    if (
      !template ||
      template.status !== "active" ||
      !template.publishedVersionId
    )
      throw new PermitTemplateInactiveError();
    const version = await this.templates.findVersion(
      tenant.id,
      template.publishedVersionId,
    );
    if (!version) throw new PermitTemplateInactiveError();
    const content = version.content;
    const id = generateId();
    const now = new Date(this.ctx.now());
    const children: Statement[] = [];
    let header: Pick<
      PermitRow,
      | "description"
      | "areaId"
      | "locationId"
      | "workZoneId"
      | "personInChargeId"
      | "contractor"
      | "equipment"
      | "fieldValues"
      | "copiedFromId"
    > = {
      description: "",
      areaId: null,
      locationId: null,
      workZoneId: null,
      personInChargeId: principal.userId,
      contractor: null,
      equipment: null,
      fieldValues: {},
      copiedFromId: null,
    };
    let copiedReference: string | null = null;
    if (source) {
      const { row } = source;
      copiedReference = permitReference(project.code, row.number);
      const fieldKeys = new Set(content.fields.map((f) => f.key));
      let personInChargeId: string | null = null;
      if (row.personInChargeId) {
        const pic = await this.ctx.projectPermissions(
          row.personInChargeId,
          tenant.id,
          project.id,
        );
        if (pic.has("projects.view") && pic.has("projects.permits.view"))
          personInChargeId = row.personInChargeId;
      }
      header = {
        description: row.description,
        areaId: row.areaId,
        locationId: row.locationId,
        workZoneId: row.workZoneId,
        personInChargeId: personInChargeId ?? principal.userId,
        contractor: row.contractor,
        equipment: row.equipment,
        fieldValues: Object.fromEntries(
          Object.entries(row.fieldValues).filter(([k]) => fieldKeys.has(k)),
        ),
        copiedFromId: row.id,
      };
      const crew = await this.crewRows(row.id);
      for (const member of crew)
        children.push(
          this.ctx.db
            .insert(permitCrew)
            .values({
              ...member,
              id: generateId(),
              permitId: id,
              createdAt: now,
              createdBy: principal.userId,
            }),
        );
      const items = new Map(
        stageItems(content, "request").map((i) => [i.key, i]),
      );
      for (const check of (await this.checkRows(row.id)).filter(
        (c) => c.occasion === "request",
      )) {
        const item = items.get(check.itemKey);
        if (!item) continue;
        children.push(
          this.ctx.db.insert(permitCheck).values({
            id: generateId(),
            companyId: tenant.id,
            permitId: id,
            occasion: "request",
            itemKey: check.itemKey,
            answer: check.answer,
            reading: check.reading,
            note: check.note,
            passed: checkAnswerPasses(item, {
              key: check.itemKey,
              answer: check.answer,
              reading: check.reading,
              note: check.note,
            }),
            answeredBy: principal.userId,
            answeredAt: now,
          }),
        );
      }
      if (content.riskAssessment !== "not_used") {
        const today = this.ctx.today(tenant);
        const links = await this.linkDtos(
          tenant.id,
          today,
          await this.linkRows(row.id),
        );
        links
          .filter((l) => l.usable)
          .forEach((l, position) =>
            children.push(
              this.ctx.db.insert(permitRiskAssessment).values({
                id: generateId(),
                companyId: tenant.id,
                permitId: id,
                revisionId: l.revisionId,
                seriesId: l.seriesId,
                position,
                createdAt: now,
                createdBy: principal.userId,
              }),
            ),
          );
      }
    }
    await withRecordNumber(PERMIT_NUMBER_INDEX, async () => {
      const number = await this.ctx.numbers.peek(project.id, "permit");
      const row: PermitRow = {
        id,
        searchKey: "",
        companyId: tenant.id,
        projectId: project.id,
        number,
        templateId: template.id,
        templateVersionId: version.id,
        category: template.category,
        status: "draft",
        ...header,
        startsAt: null,
        endsAt: null,
        originalEndsAt: null,
        extensionCount: 0,
        requesterId: principal.userId,
        currentStep: 0,
        round: 0,
        submittedAt: null,
        submittedBy: null,
        reviewStartedAt: null,
        reviewStartedBy: null,
        changesRequestedAt: null,
        changesRequestedBy: null,
        changesRequestedReason: null,
        rejectedAt: null,
        rejectedBy: null,
        rejectedReason: null,
        approvedAt: null,
        activatedAt: null,
        activatedBy: null,
        activationConfirmations: null,
        suspended: false,
        closureRequestedAt: null,
        closureRequestedBy: null,
        closureRequestNote: null,
        closedAt: null,
        closedBy: null,
        closingNote: null,
        expiredAt: null,
        cancelledAt: null,
        cancelledBy: null,
        cancelReason: null,
        riskAssessmentAttention: false,
        version: 1,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      };
      await new UnitOfWork(this.ctx.db)
        .add(
          this.ctx.numbers.claim(project.id, "permit", number),
          this.ctx.db
            .insert(permit)
            .values({ ...row, searchKey: normalizeSearchText(row.description) }),
          ...children,
          ...this.ctx.record(
            principal.userId,
            { row, project, template },
            {
              audit: copiedReference ? "permit.copied" : "permit.created",
              activity: copiedReference ? "permit.copied" : "permit.created",
              newValue: {
                reference: permitReference(project.code, number),
                template: template.nameEn,
                versionNo: version.versionNo,
                copiedFrom: copiedReference,
              },
            },
          ),
        )
        .commit();
    });
    return this.detail(tenant, project, principal, id);
  }

  // ---- Header, crew, links, request checks (US-048) --------------------------------------

  private validateFieldValues(
    fields: readonly PermitFieldDef[],
    values: FieldValues,
  ): FieldValues {
    const byKey = new Map(fields.map((f) => [f.key, f]));
    const issues: { path: string; message: string }[] = [];
    const result: FieldValues = {};
    for (const [key, value] of Object.entries(values)) {
      const field = byKey.get(key);
      const path = `fieldValues.${key}`;
      if (!field) {
        issues.push({ path, message: "unknown" });
        continue;
      }
      if (value === null || value === "") {
        result[key] = null;
        continue;
      }
      switch (field.kind) {
        case "text":
        case "long_text": {
          const max =
            field.kind === "text"
              ? PERMIT_LIMITS.textValueMax
              : PERMIT_LIMITS.longTextValueMax;
          if (typeof value !== "string" || value.trim().length > max)
            issues.push({ path, message: "invalid" });
          else result[key] = value.trim();
          break;
        }
        case "number":
          if (
            typeof value !== "number" ||
            !Number.isFinite(value) ||
            Math.abs(value) > PERMIT_LIMITS.numberAbsMax
          )
            issues.push({ path, message: "invalid" });
          else result[key] = value;
          break;
        case "datetime":
          if (
            typeof value !== "number" ||
            !Number.isInteger(value) ||
            value < 0
          )
            issues.push({ path, message: "invalid" });
          else result[key] = value;
          break;
        case "yes_no":
          if (typeof value !== "boolean")
            issues.push({ path, message: "invalid" });
          else result[key] = value;
          break;
        case "choice":
          if (
            typeof value !== "string" ||
            !(field.options ?? []).some((o) => o.key === value)
          )
            issues.push({ path, message: "invalid" });
          else result[key] = value;
          break;
      }
    }
    if (issues.length > 0) throw new ValidationError(issues);
    return result;
  }

  async updateHeader(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    input: UpdatePermitRequest,
  ): Promise<PermitDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertDraftEditor(loaded);
    const { row, content } = loaded;
    this.assertVersion(row, input.version);
    const next: Partial<PermitRow> = {};
    if (input.description !== undefined)
      next.description = input.description.trim();
    if (input.contractor !== undefined)
      next.contractor = input.contractor ?? null;
    if (input.equipment !== undefined) next.equipment = input.equipment ?? null;
    if (input.startsAt !== undefined)
      next.startsAt = input.startsAt === null ? null : new Date(input.startsAt);
    if (input.endsAt !== undefined) {
      next.endsAt = input.endsAt === null ? null : new Date(input.endsAt);
      next.originalEndsAt = next.endsAt;
    }
    if (input.fieldValues !== undefined)
      next.fieldValues = {
        ...row.fieldValues,
        ...this.validateFieldValues(
          content.fields,
          input.fieldValues as FieldValues,
        ),
      };
    if (input.personInChargeId !== undefined) {
      if (input.personInChargeId !== null) {
        const granted = await this.ctx.projectPermissions(
          input.personInChargeId,
          tenant.id,
          project.id,
        );
        if (
          !granted.has("projects.view") ||
          !granted.has("projects.permits.view")
        )
          throw new ValidationError([
            { path: "personInChargeId", message: "notOnProject" },
          ]);
      }
      next.personInChargeId = input.personInChargeId;
    }
    if (input.place !== undefined) {
      const place = input.place ?? {};
      const issues = await this.ctx.places.validateSelection(
        tenant.id,
        project.id,
        place,
        {
          allowInactiveIds: [row.areaId, row.locationId, row.workZoneId].filter(
            (v): v is string => v !== null,
          ),
        },
      );
      if (issues.length > 0)
        throw new ValidationError(
          issues.map((i) => ({ ...i, path: `place.${i.path}` })),
        );
      next.areaId = place.areaId ?? null;
      next.locationId = place.locationId ?? null;
      next.workZoneId = place.workZoneId ?? null;
    }
    const startsAt =
      (next.startsAt !== undefined ? next.startsAt : row.startsAt)?.getTime() ??
      null;
    const endsAt =
      (next.endsAt !== undefined ? next.endsAt : row.endsAt)?.getTime() ?? null;
    if (input.startsAt !== undefined || input.endsAt !== undefined) {
      const issues = permitTimeIssues(
        startsAt,
        endsAt,
        content.validity.maxHours,
        this.ctx.now(),
      );
      if (issues.includes("too_long"))
        throw new PermitDurationError(content.validity.maxHours);
      const shown = issues.filter((i) => i !== "too_long");
      if (shown.length > 0)
        throw new ValidationError(
          shown.map((issue) => ({
            path: issue === "end_before_start" ? "endsAt" : "startsAt",
            message: issue,
          })),
        );
    }
    const keys = (Object.keys(next) as (keyof PermitRow)[]).filter((k) => {
      const a = next[k];
      const b = row[k];
      const plain = (v: unknown) =>
        v instanceof Date
          ? v.getTime()
          : typeof v === "object"
            ? JSON.stringify(v)
            : v;
      return plain(a) !== plain(b);
    });
    if (keys.length === 0) return this.toDto(tenant, loaded);
    const plain = (v: unknown): unknown =>
      v instanceof Date ? v.getTime() : v;
    const before = Object.fromEntries(keys.map((k) => [k, plain(row[k])]));
    const after = Object.fromEntries(keys.map((k) => [k, plain(next[k])]));
    const { updated, statements } = this.moved(loaded, principal, next);
    statements.push(
      ...this.ctx.record(
        principal.userId,
        { ...this.naming(loaded), row: updated },
        {
          audit: "permit.updated",
          activity: "permit.updated",
          oldValue: before,
          newValue: after,
          changes: { before, after },
        },
      ),
    );
    await this.commitGuarded(row, statements, "conflict");
    return this.detail(tenant, project, principal, id);
  }

  /** O-212: crew on Draft (editors), and on Approved and Active permits (person in charge, `.control`). */
  async setCrew(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    input: {
      version: number;
      crew: {
        workforceMemberId?: string | null;
        name?: string | null;
        company?: string | null;
      }[];
    },
  ): Promise<PermitDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    const { row, access } = loaded;
    if (row.cancelledAt !== null || row.rejectedAt !== null)
      throw new PermitLockedError();
    if (row.status === "draft") {
      if (!access.editor) throw new PermitNotEditorError();
    } else if (row.status === "approved" || row.status === "active") {
      this.assertNotExpired(row);
      if (!(access.personInCharge || access.control))
        throw new ForbiddenError();
    } else throw new PermitLockedError();
    this.assertVersion(row, input.version);
    if (input.crew.length > PERMIT_LIMITS.crewMax)
      throw new PermitLimitError("crew", PERMIT_LIMITS.crewMax);
    const memberIds = input.crew.flatMap((m) =>
      m.workforceMemberId ? [m.workforceMemberId] : [],
    );
    if (new Set(memberIds).size !== memberIds.length)
      throw new ValidationError([{ path: "crew", message: "duplicate" }]);
    const resolved = await new WorkforceDirectory(this.ctx.db).resolve(
      tenant.id,
      memberIds,
    );
    const now = new Date(this.ctx.now());
    const rows: PermitCrewRow[] = [];
    for (const [position, member] of input.crew.entries()) {
      if (member.workforceMemberId) {
        const found = resolved.get(member.workforceMemberId);
        if (!found || found.archived)
          throw new ValidationError([
            {
              path: `crew.${String(position)}.workforceMemberId`,
              message: "notFound",
            },
          ]);
        rows.push({
          id: generateId(),
          companyId: tenant.id,
          permitId: row.id,
          position,
          workforceMemberId: found.id,
          name: found.fullName,
          company: member.company ?? null,
          createdAt: now,
          createdBy: principal.userId,
        });
      } else {
        rows.push({
          id: generateId(),
          companyId: tenant.id,
          permitId: row.id,
          position,
          workforceMemberId: null,
          name: member.name ?? "",
          company: member.company ?? null,
          createdAt: now,
          createdBy: principal.userId,
        });
      }
    }
    const { updated, statements } = this.moved(loaded, principal, {});
    statements.push(
      this.ctx.db.delete(permitCrew).where(eq(permitCrew.permitId, row.id)),
      ...rows.map((r) => this.ctx.db.insert(permitCrew).values(r)),
      ...this.ctx.record(
        principal.userId,
        { ...this.naming(loaded), row: updated },
        {
          audit: "permit.crew_changed",
          activity: "permit.crew_changed",
          newValue: { crew: rows.length },
          snapshot: { counts: { crew: rows.length } },
        },
      ),
    );
    await this.commitGuarded(row, statements, "conflict");
    return this.detail(tenant, project, principal, id);
  }

  /** O-221, T-110: links on Draft; on Approved only to replace an unusable link with the current revision. */
  async setRiskAssessments(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    input: { version: number; revisionIds: string[] },
  ): Promise<PermitDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    const { row, access, content } = loaded;
    if (row.cancelledAt !== null) throw new PermitLockedError();
    const relink = row.status === "approved";
    if (row.status === "draft") {
      if (!access.editor) throw new PermitNotEditorError();
    } else if (relink) {
      this.assertNotExpired(row);
      if (!(access.requester || access.personInCharge || access.manage))
        throw new ForbiddenError();
    } else throw new PermitLockedError();
    this.assertVersion(row, input.version);
    if (content.riskAssessment === "not_used" && input.revisionIds.length > 0)
      throw new ValidationError([{ path: "revisionIds", message: "notUsed" }]);
    const ids = [...new Set(input.revisionIds)];
    if (ids.length > PERMIT_LIMITS.linksMax)
      throw new PermitLimitError("links", PERMIT_LIMITS.linksMax);
    const directory = new RiskAssessmentDirectory(
      this.ctx.db,
      this.ctx.resolver,
    );
    const today = this.ctx.today(tenant);
    const described = [];
    const refused: string[] = [];
    for (const revisionId of ids) {
      const found = await directory.describe(tenant.id, revisionId);
      if (
        !found ||
        found.projectId !== project.id ||
        !(await directory.isUsable(tenant.id, revisionId, today))
      )
        refused.push(found?.reference ?? revisionId);
      else described.push(found);
    }
    if (refused.length > 0)
      throw new PermitRiskAssessmentNotUsableError(refused);
    const existing = await this.linkRows(row.id);
    if (relink) {
      // Same assessments: only the revision of each series may change (T-110).
      const before = new Set(existing.map((l) => l.seriesId));
      const after = new Set(described.map((d) => d.seriesId));
      if (before.size !== after.size || [...after].some((s) => !before.has(s)))
        throw new ValidationError([
          { path: "revisionIds", message: "sameAssessmentsOnly" },
        ]);
    }
    const now = new Date(this.ctx.now());
    const { updated, statements } = this.moved(loaded, principal, {
      riskAssessmentAttention: false,
    });
    statements.push(
      this.ctx.db
        .delete(permitRiskAssessment)
        .where(eq(permitRiskAssessment.permitId, row.id)),
      ...described.map((d, position) =>
        this.ctx.db.insert(permitRiskAssessment).values({
          id: generateId(),
          companyId: tenant.id,
          permitId: row.id,
          revisionId: d.id,
          seriesId: d.seriesId,
          position,
          createdAt: now,
          createdBy: principal.userId,
        }),
      ),
      ...this.ctx.record(
        principal.userId,
        { ...this.naming(loaded), row: updated },
        {
          audit: "permit.risk_assessments_changed",
          activity: "permit.risk_assessments_changed",
          oldValue: { revisions: existing.map((l) => l.revisionId) },
          newValue: { references: described.map((d) => d.reference), relink },
          snapshot: { counts: { links: described.length } },
        },
      ),
    );
    await this.commitGuarded(row, statements, "conflict");
    return this.detail(tenant, project, principal, id);
  }

  /** The answer rows of an occasion (request, activation, resume-n, extension-n, closure). */
  checkStatements(
    loaded: Pick<Loaded, "row" | "content">,
    principal: Principal,
    stage: "request" | "activation" | "closure" | "revalidation",
    occasion: string,
    answers: readonly PermitCheckAnswer[],
  ): Statement[] {
    const items =
      stage === "revalidation"
        ? stageItems(loaded.content, "activation").filter(
            (i) => i.recheck === true,
          )
        : stageItems(loaded.content, stage);
    const byKey = new Map(items.map((i) => [i.key, i]));
    const unknown = answers.filter((a) => !byKey.has(a.key)).map((a) => a.key);
    if (unknown.length > 0)
      throw new ValidationError(
        unknown.map((k) => ({ path: `answers.${k}`, message: "unknown" })),
      );
    const now = new Date(this.ctx.now());
    return answers.map((a) => {
      const item = byKey.get(a.key);
      if (!item) throw new Error("unreachable");
      return this.ctx.db.insert(permitCheck).values({
        id: generateId(),
        companyId: loaded.row.companyId,
        permitId: loaded.row.id,
        occasion,
        itemKey: a.key,
        answer: item.kind === "confirm" ? (a.answer ?? null) : null,
        reading: item.kind === "reading" ? (a.reading ?? null) : null,
        note: a.note ?? null,
        passed: checkAnswerPasses(item, a),
        answeredBy: principal.userId,
        answeredAt: now,
      });
    });
  }

  async saveRequestChecks(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    input: { version: number; answers: PermitCheckAnswer[] },
  ): Promise<PermitDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertDraftEditor(loaded);
    const { row } = loaded;
    this.assertVersion(row, input.version);
    const checks = this.checkStatements(
      loaded,
      principal,
      "request",
      "request",
      input.answers,
    );
    const { updated, statements } = this.moved(loaded, principal, {});
    statements.push(
      this.ctx.db
        .delete(permitCheck)
        .where(
          and(
            eq(permitCheck.permitId, row.id),
            eq(permitCheck.occasion, "request"),
          ),
        ),
      ...checks,
      ...this.ctx.record(
        principal.userId,
        { ...this.naming(loaded), row: updated },
        {
          audit: "permit.request_checks_saved",
          newValue: { answers: input.answers.length },
        },
      ),
    );
    await this.commitGuarded(row, statements, "conflict");
    return this.detail(tenant, project, principal, id);
  }

  // ---- Files (O-225) ---------------------------------------------------------------------

  async addFile(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    upload: File,
    slot: string,
  ): Promise<PermitFileDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    const { row, access, content } = loaded;
    if (row.cancelledAt !== null || row.rejectedAt !== null)
      throw new PermitLockedError();
    if (row.status === "draft") {
      if (!access.editor) throw new PermitNotEditorError();
    } else if (row.status === "approved" || row.status === "active") {
      this.assertNotExpired(row);
      if (!(access.personInCharge || access.control))
        throw new ForbiddenError();
    } else throw new PermitLockedError();
    if (
      slot !== PERMIT_OTHER_SLOT &&
      !content.slots.some((s) => s.key === slot)
    )
      throw new ValidationError([{ path: "slot", message: "unknown" }]);
    const links = await this.fileRows(id);
    if (links.length >= PERMIT_LIMITS.filesMax)
      throw new PermitFileLimitError(PERMIT_LIMITS.filesMax);
    const stored = await this.ctx.files.store({
      companyId: tenant.id,
      category: "permit_file",
      uploadedBy: principal.userId,
      file: upload,
      beforeWrite: this.ctx.storageCheck(tenant.id),
    });
    const now = new Date(this.ctx.now());
    const linkId = generateId();
    await new UnitOfWork(this.ctx.db)
      .add(
        stored.statement,
        this.ctx.db.insert(permitFile).values({
          id: linkId,
          companyId: tenant.id,
          permitId: id,
          fileId: stored.row.id,
          slot,
          removedAt: null,
          removedBy: null,
          createdAt: now,
          createdBy: principal.userId,
        }),
        ...this.ctx.record(principal.userId, this.naming(loaded), {
          audit: "permit.file_added",
          activity: "permit.file_added",
          newValue: {
            size: stored.row.sizeBytes,
            type: stored.row.contentType,
            slot,
          },
          snapshot: { fileName: stored.row.fileName },
        }),
      )
      .commit();
    const found = (await this.fileDtos(loaded, await this.fileRows(id))).find(
      (f) => f.id === linkId,
    );
    if (!found) throw new NotFoundError();
    return found;
  }

  async removeFile(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    linkId: string,
  ): Promise<void> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertDraftEditor(loaded);
    const link = (await this.fileRows(id)).find((f) => f.id === linkId);
    if (!link) throw new NotFoundError();
    await new UnitOfWork(this.ctx.db)
      .add(
        this.ctx.db
          .update(permitFile)
          .set({
            removedAt: new Date(this.ctx.now()),
            removedBy: principal.userId,
          })
          .where(eq(permitFile.id, linkId)),
        ...this.ctx.record(principal.userId, this.naming(loaded), {
          audit: "permit.file_removed",
          activity: "permit.file_removed",
          oldValue: { fileId: link.fileId, slot: link.slot },
        }),
      )
      .commit();
  }

  async openFile(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    linkId: string,
  ): Promise<OpenedFile | null> {
    await this.load(tenant, project, principal, id);
    const link = await this.ctx.db
      .select()
      .from(permitFile)
      .where(and(eq(permitFile.permitId, id), eq(permitFile.id, linkId)))
      .get();
    if (!link || link.removedAt !== null) return null;
    return this.ctx.files.open(link.fileId, tenant.id);
  }

  // ---- History and comments (PLT-36, O-227) ----------------------------------------------

  async history(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    before: string | undefined,
  ): Promise<TimelinePageDto> {
    const { row } = await this.load(tenant, project, principal, id);
    const { rows, next } = await this.ctx.activity.listForEntity(
      tenant.id,
      { type: "permit", id: row.id },
      { before: parseActivityCursor(before), limit: 50 },
    );
    const actors = await userSummaries(
      this.ctx.db,
      rows.flatMap((r) => (r.actorUserId ? [r.actorUserId] : [])),
    );
    const items: ActivityEntryDto[] = rows.map((entry) => {
      const actor = entry.actorUserId
        ? actors.get(entry.actorUserId)
        : undefined;
      const name = entry.action as ActivityEntryDto["action"];
      return {
        id: entry.id,
        action: name,
        group: ACTIVITY_ACTIONS[name],
        actorName: actor?.fullName ?? null,
        actorFormer: actor
          ? actor.former || actor.companyId !== tenant.id
          : false,
        occurredAt: entry.occurredAt.getTime(),
        changes: entry.changes
          ? (JSON.parse(entry.changes) as ActivityEntryDto["changes"])
          : null,
        snapshot: entry.snapshot
          ? (JSON.parse(entry.snapshot) as ActivityEntryDto["snapshot"])
          : {},
      };
    });
    return { nextBefore: next, items };
  }

  commentTarget(loaded: Pick<Loaded, "row" | "access">): CommentTarget {
    const { row } = loaded;
    return {
      companyId: row.companyId,
      projectId: row.projectId,
      entityType: "permit",
      entityId: row.id,
      locked:
        row.status === "closed" ||
        row.cancelledAt !== null ||
        row.rejectedAt !== null ||
        loaded.access.archived,
    };
  }

  async comments(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    before: string | undefined,
  ): Promise<CommentPageDto> {
    const loaded = await this.load(tenant, project, principal, id);
    const target = this.commentTarget(loaded);
    const { rows, nextBefore } = await this.ctx.comments.list(
      target,
      parseCommentCursor(before),
    );
    const authors = [...new Set(rows.map((r) => r.authorId))];
    const names = await userSummaries(this.ctx.db, authors);
    const see = this.canSee(loaded.row);
    const still = new Set<string>();
    for (const author of authors) if (await see(author)) still.add(author);
    return {
      comments: rows.map((r): CommentDto => ({
        id: r.id,
        author: {
          id: r.authorId,
          name: names.get(r.authorId)?.fullName ?? "",
          stillHasAccess: still.has(r.authorId),
        },
        body: r.body,
        createdAt: r.createdAt.getTime(),
        editedAt: r.editedAt?.getTime() ?? null,
        canEdit:
          !target.locked && this.ctx.comments.editable(r, principal.userId),
      })),
      nextBefore,
      locked: target.locked,
    };
  }

  async addComment(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    body: string,
  ): Promise<CommentDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    if (
      (await this.ctx.comments.recentCount(principal.userId)) >=
      COMMENT_LIMITS.postsPerMinute
    )
      throw new RateLimitedError();
    const target = this.commentTarget(loaded);
    const { row: posted, statements } = this.ctx.comments.add(
      target,
      principal.userId,
      body,
    );
    const { row } = loaded;
    const previous = await this.ctx.comments.list(target, null);
    const see = this.canSee(row);
    const recipients: string[] = [];
    for (const userId of new Set([
      row.requesterId,
      ...(row.personInChargeId ? [row.personInChargeId] : []),
      ...(row.reviewStartedBy ? [row.reviewStartedBy] : []),
      ...previous.rows.map((r) => r.authorId),
    ])) {
      if (userId !== principal.userId && (await see(userId)))
        recipients.push(userId);
    }
    statements.push(
      ...(await this.ctx.notifications.groupedEntries(
        {
          type: "permit.comment_added",
          companyId: tenant.id,
          projectId: project.id,
          entityType: "permit",
          entityId: row.id,
          actorUserId: principal.userId,
          params: this.ctx.params(this.naming(loaded)),
          recipients,
        },
        COMMENT_LIMITS.groupWindowMs,
      )),
    );
    await new UnitOfWork(this.ctx.db).add(...statements).commit();
    const names = await userSummaries(this.ctx.db, [principal.userId]);
    return {
      id: posted.id,
      author: {
        id: principal.userId,
        name: names.get(principal.userId)?.fullName ?? "",
        stillHasAccess: true,
      },
      body: posted.body,
      createdAt: posted.createdAt.getTime(),
      editedAt: null,
      canEdit: true,
    };
  }

  async editComment(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    commentId: string,
    body: string,
  ): Promise<CommentDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    const target = this.commentTarget(loaded);
    const existing = await this.ctx.comments.find(target, commentId);
    if (!existing) throw new NotFoundError();
    const { row: edited, statements } = this.ctx.comments.edit(
      target,
      existing,
      principal.userId,
      body,
    );
    await new UnitOfWork(this.ctx.db).add(...statements).commit();
    const names = await userSummaries(this.ctx.db, [principal.userId]);
    return {
      id: edited.id,
      author: {
        id: principal.userId,
        name: names.get(principal.userId)?.fullName ?? "",
        stillHasAccess: true,
      },
      body: edited.body,
      createdAt: edited.createdAt.getTime(),
      editedAt: edited.editedAt?.getTime() ?? null,
      canEdit: this.ctx.comments.editable(edited, principal.userId),
    };
  }
}
