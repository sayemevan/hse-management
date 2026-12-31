import { type ListReader, type ListRows } from "../../platform/reporting";
import { searchCondition } from "../../platform/search";
import {
  ACTIVITY_ACTIONS,
  type ActivityEntryDto,
  allowedRiskAssessmentTransitions,
  COMMENT_LIMITS,
  type CommentDto,
  type CommentPageDto,
  type CompareRowDto,
  type ControlActionDto,
  type CopySourceDto,
  type CopySourcesQuery,
  daysBetween,
  generateId,
  highestBand,
  isCompanyWideRole,
  isRiskAssessmentOpen,
  type MyRiskAssessmentsPageDto,
  type MyRiskAssessmentsQuery,
  type MyRiskAssessmentTab,
  recordNumberFor,
  type PlaceSelection,
  rateRisk,
  RISK_ASSESSMENT_LIMITS,
  type RiskAssessmentAccessDto,
  type RiskAssessmentCompareDto,
  type RiskAssessmentCountsDto,
  type RiskAssessmentDto,
  type RiskAssessmentFileDto,
  type RiskAssessmentListQuery,
  type RiskAssessmentPageDto,
  riskAssessmentReadiness,
  riskAssessmentReference,
  type RiskAssessmentRevisionDto,
  type RiskAssessmentSummaryDto,
  type RiskBandKey,
  type RiskMatrix,
  type RiskPersonRefDto,
  type RiskTeamMemberDto,
  type TimelinePageDto,
  type WorksheetControlDto,
  type WorksheetStepDto,
  addIsoDays,
  type createRiskAssessmentRequestSchema,
  type riskTeamRequestSchema,
  type updateRiskAssessmentRequestSchema,
  type worksheetRequestSchema,
  normalizeSearchText,
  zonedDayStart,
  type RiskAssessmentFilter,
} from "@hse/shared";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  or,
  type SQL,
  sql,
  gte,
  lt,
  ne,
} from "drizzle-orm";
import type { z } from "zod";

import type { Principal } from "../../core/auth/principal";
import type { TenantCompany } from "../../core/context/tenant";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  ValidationError,
} from "../../core/errors/app-error";
import { countIf } from "../../database/count-if";
import { type Statement, UnitOfWork } from "../../database/unit-of-work";
import { parseActivityCursor } from "../../platform/activity";
import { type CommentTarget, parseCommentCursor } from "../../platform/comment";
import {
  file as fileTable,
  type OpenedFile,
} from "../../platform/file-storage";
import { ActionDirectory } from "../action";
import { userSummaries } from "../identity";
import {
  ProjectArchivedError,
  ProjectDirectory,
  withRecordNumber,
} from "../project";
import { RiskMatrixDirectory, type RiskMatrixVersion } from "../risk";
import { WorkforceDirectory } from "../workforce";
import { HazardTypeService } from "./hazard-type.service";
import {
  RiskAssessmentContext,
  type RiskAssessmentProject,
} from "./risk-assessment-context";
import {
  HazardTypeInactiveError,
  NotEditorError,
  ProjectNotAcceptingRecordsError,
  ResidualAboveInitialError,
  RevisionOpenError,
  RiskAssessmentFileLimitError,
  RiskAssessmentLimitError,
  RiskAssessmentLockedError,
  RiskAssessmentTransitionError,
} from "./risk-assessment.errors";
import {
  riskAssessment,
  riskAssessmentControl,
  type RiskAssessmentControlRow,
  riskAssessmentFile,
  type RiskAssessmentFileRow,
  riskAssessmentHazard,
  type RiskAssessmentHazardRow,
  riskAssessmentMember,
  type RiskAssessmentMemberRow,
  type RiskAssessmentRow,
  riskAssessmentStep,
  type RiskAssessmentStepRow,
} from "./risk-assessment.schema";

export const RISK_ASSESSMENT_NUMBER_INDEX =
  "risk_assessment.project_id, risk_assessment.number, risk_assessment.revision";
/** SQLite raises this for `json('…')`: a guard of the batch failed (T-58 pattern). */
const GUARD = "malformed JSON";
/** O-197: projects where assessments may be created, revised and approved. */
export const ACCEPTING_STATUSES = ["mobilization", "active", "on_hold"];

type CreateInput = z.output<typeof createRiskAssessmentRequestSchema>;
type HeaderInput = z.output<typeof updateRiskAssessmentRequestSchema>;
type TeamInput = z.output<typeof riskTeamRequestSchema>;
type WorksheetInput = z.output<typeof worksheetRequestSchema>;

/** T-101: what the caller may do with one revision. */
export interface RiskAssessmentAccess {
  userId: string;
  granted: ReadonlySet<string>;
  archived: boolean;
  view: boolean;
  prepare: boolean;
  approve: boolean;
  manage: boolean;
  owner: boolean;
  /** A team member with a user account. */
  team: boolean;
  /** May change a Draft: owner, team user holding `.prepare`, or `.manage`. */
  editor: boolean;
}

export interface Loaded {
  row: RiskAssessmentRow;
  project: RiskAssessmentProject;
  access: RiskAssessmentAccess;
  team: RiskAssessmentMemberRow[];
}

export interface WorksheetRows {
  steps: RiskAssessmentStepRow[];
  hazards: RiskAssessmentHazardRow[];
  controls: RiskAssessmentControlRow[];
}

/** T-101: the one access rule. */
export function riskAssessmentAccess(
  userId: string,
  granted: ReadonlySet<string>,
  row: Pick<RiskAssessmentRow, "ownerId">,
  teamUserIds: readonly string[],
  archived: boolean,
): RiskAssessmentAccess {
  const prepare = granted.has("projects.risk_assessments.prepare");
  const manage = granted.has("projects.risk_assessments.manage");
  const owner = row.ownerId === userId;
  const team = teamUserIds.includes(userId);
  return {
    userId,
    granted,
    archived,
    view: granted.has("projects.risk_assessments.view"),
    prepare,
    approve: granted.has("projects.risk_assessments.approve"),
    manage,
    owner,
    team,
    editor: owner || (team && prepare) || manage,
  };
}

/** O-205: who may see Draft, Submitted and Cancelled revisions. */
export function mayViewDrafts(access: RiskAssessmentAccess): boolean {
  return (
    access.owner ||
    access.team ||
    access.prepare ||
    access.approve ||
    access.manage
  );
}

export function isDraftLike(
  row: Pick<RiskAssessmentRow, "status" | "cancelledAt">,
): boolean {
  return isRiskAssessmentOpen(row.status) || row.cancelledAt !== null;
}

export function mayView(
  access: RiskAssessmentAccess,
  row: Pick<RiskAssessmentRow, "status" | "cancelledAt">,
): boolean {
  if (isDraftLike(row)) return mayViewDrafts(access);
  return access.view || mayViewDrafts(access);
}

export function placeOf(
  row: Pick<RiskAssessmentRow, "areaId" | "locationId" | "workZoneId">,
): string | null {
  return row.workZoneId ?? row.locationId ?? row.areaId;
}

function errorText(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error);
}

function isUnique(error: unknown, text: string): boolean {
  const message = errorText(error);
  return message.includes("UNIQUE") && message.includes(text);
}

/** A rating's stored columns (T-87): recomputed on the server from the levels. */
export interface RatingColumns {
  likelihood: number | null;
  consequence: number | null;
  score: number | null;
  band: RiskBandKey | null;
  bandLabel: { en: string; ar: string | null } | null;
}

const NO_RATING: RatingColumns = {
  likelihood: null,
  consequence: null,
  score: null,
  band: null,
  bandLabel: null,
};

export function rateColumns(
  matrix: RiskMatrix,
  levels: { likelihood: number; consequence: number } | null | undefined,
  path: string,
): RatingColumns {
  if (!levels) return NO_RATING;
  const rating = rateRisk(matrix, levels.likelihood, levels.consequence);
  if (!rating) throw new ValidationError([{ path, message: "invalid" }]);
  return {
    likelihood: levels.likelihood,
    consequence: levels.consequence,
    score: rating.score,
    band: rating.band.key,
    bandLabel: { en: rating.band.label.en, ar: rating.band.label.ar ?? null },
  };
}

/** Re-scores stored levels on another matrix version (O-195): same size keeps, else clears. */
export function rerateColumns(
  matrix: RiskMatrix,
  fromSize: number,
  likelihood: number | null,
  consequence: number | null,
): RatingColumns {
  if (likelihood === null || consequence === null || matrix.size !== fromSize)
    return NO_RATING;
  return rateColumns(matrix, { likelihood, consequence }, "rating");
}

export function initialColumns(c: RatingColumns) {
  return {
    initialLikelihood: c.likelihood,
    initialConsequence: c.consequence,
    initialScore: c.score,
    initialBand: c.band,
    initialBandLabel: c.bandLabel,
  };
}

export function residualColumns(c: RatingColumns) {
  return {
    residualLikelihood: c.likelihood,
    residualConsequence: c.consequence,
    residualScore: c.score,
    residualBand: c.band,
    residualBandLabel: c.bandLabel,
  };
}

export function teamAssessmentIds(userId: string): SQL {
  return sql`${riskAssessment.id} in (select assessment_id from risk_assessment_member where user_id = ${userId})`;
}

/** O-205: readers without draft rights see approved revisions and their own drafts. */
export function riskAssessmentVisibility(
  userId: string,
  granted: ReadonlySet<string>,
): SQL | undefined {
  if (
    granted.has("projects.risk_assessments.prepare") ||
    granted.has("projects.risk_assessments.approve") ||
    granted.has("projects.risk_assessments.manage")
  )
    return undefined;
  const own = or(
    eq(riskAssessment.ownerId, userId),
    teamAssessmentIds(userId),
  );
  if (!granted.has("projects.risk_assessments.view")) return own;
  return or(
    and(
      inArray(riskAssessment.status, ["approved", "superseded"]),
      isNull(riskAssessment.cancelledAt),
    ),
    own,
  );
}

/** The current revision of each series: approved and in force, else the open one. */
export function currentRiskAssessment(): SQL {
  return sql`(${riskAssessment.cancelledAt} is null and ${riskAssessment.retiredAt} is null and (
    ${riskAssessment.status} = 'approved'
    or (${riskAssessment.status} in ('draft', 'submitted') and not exists (
      select 1 from risk_assessment other
      where other.series_id = ${riskAssessment.seriesId} and other.status = 'approved' and other.retired_at is null
    ))
  ))`;
}

/** Submitted assessments this person took no part in: what an approver may decide on. */
export function waitsForAssessor(userId: string): SQL | undefined {
  return and(
    eq(riskAssessment.status, "submitted"),
    isNull(riskAssessment.cancelledAt),
    ne(riskAssessment.ownerId, userId),
    sql`coalesce(${riskAssessment.submittedBy}, '') <> ${userId}`,
    sql`not (${teamAssessmentIds(userId)})`,
  );
}

/** PLT-35: the filters of the register, its counts and the dashboards. */
export function riskAssessmentFilter(
  filter: RiskAssessmentFilter,
  today: string,
): SQL {
  const approved = eq(riskAssessment.status, "approved");
  const matches = (): (SQL | undefined)[] => {
    switch (filter) {
      case "draft":
        return [eq(riskAssessment.status, "draft")];
      case "awaiting_approval":
        return [eq(riskAssessment.status, "submitted")];
      case "approved":
        return [approved];
      case "review_overdue":
        return [approved, sql`${riskAssessment.reviewDueOn} < ${today}`];
      case "high_residual":
        return [
          approved,
          inArray(riskAssessment.highestResidual, ["high", "critical"]),
        ];
    }
  };
  return and(
    isNull(riskAssessment.cancelledAt),
    isNull(riskAssessment.retiredAt),
    ...matches(),
  ) as SQL;
}

/** PLT-35, US-059 – US-062: assessments, access, worksheet, files, lists, history. */
/** US-070: the assessments of the register, and their order. */
export function riskAssessmentRows(
  query: Omit<RiskAssessmentListQuery, "offset" | "limit">,
  { company, projectId, userId, granted, today }: ListReader,
): ListRows {
  const conditions: (SQL | undefined)[] = [
    eq(riskAssessment.companyId, company.id),
    eq(riskAssessment.projectId, projectId),
    riskAssessmentVisibility(userId, granted),
  ];
  // A filter says itself which revisions it shows: an open revision of an approved assessment
  // is counted as a draft, so the draft list has it too (PLT-46 FR-2).
  if (query.filter)
    conditions.push(riskAssessmentFilter(query.filter, today));
  else if (!query.all) conditions.push(currentRiskAssessment());
  if (query.from)
    conditions.push(
      gte(
        riskAssessment.approvedAt,
        new Date(zonedDayStart(query.from, company.timeZone)),
      ),
    );
  if (query.to)
    conditions.push(
      lt(
        riskAssessment.approvedAt,
        new Date(zonedDayStart(addIsoDays(query.to, 1), company.timeZone)),
      ),
    );
  if (query.kind) conditions.push(eq(riskAssessment.kind, query.kind));
  if (query.band)
    conditions.push(eq(riskAssessment.highestResidual, query.band));
  if (query.place) {
    conditions.push(
      or(
        eq(riskAssessment.areaId, query.place),
        eq(riskAssessment.locationId, query.place),
        eq(riskAssessment.workZoneId, query.place),
      ),
    );
  }
  if (query.search) {
    const number = recordNumberFor("risk_assessment", query.search);
    const text = searchCondition(riskAssessment.searchKey, query.search);
    conditions.push(
      number !== null ? or(eq(riskAssessment.number, number), text) : text,
    );
  }
  return {
    where: and(...conditions),
    order: [
      sql`case ${riskAssessment.status} when 'submitted' then 0 when 'draft' then 1 when 'approved' then 2 else 3 end`,
      desc(riskAssessment.number),
      desc(riskAssessment.revision),
    ],
  };
}

export class RiskAssessmentService {
  readonly hazardTypes: HazardTypeService;

  constructor(readonly ctx: RiskAssessmentContext) {
    this.hazardTypes = new HazardTypeService(ctx.deps);
  }

  matrices(): RiskMatrixDirectory {
    return new RiskMatrixDirectory(this.ctx.db, this.ctx.deps.clock);
  }

  async matrixVersion(
    companyId: string,
    versionNo: number,
  ): Promise<RiskMatrixVersion> {
    const found = await this.matrices().version(companyId, versionNo);
    if (!found)
      throw new Error(`Risk matrix version ${String(versionNo)} is missing`);
    return found;
  }

  // ---- Loading and access ----------------------------------------------------------------

  async findRow(
    companyId: string,
    projectId: string,
    id: string,
  ): Promise<RiskAssessmentRow | undefined> {
    return this.ctx.db
      .select()
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.companyId, companyId),
          eq(riskAssessment.projectId, projectId),
          eq(riskAssessment.id, id),
        ),
      )
      .get();
  }

  teamRows(assessmentId: string): Promise<RiskAssessmentMemberRow[]> {
    return this.ctx.db
      .select()
      .from(riskAssessmentMember)
      .where(eq(riskAssessmentMember.assessmentId, assessmentId))
      .orderBy(asc(riskAssessmentMember.position))
      .all();
  }

  async load(
    tenant: Pick<TenantCompany, "id">,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
  ): Promise<Loaded> {
    const row = await this.findRow(tenant.id, project.id, id);
    if (!row) throw new NotFoundError();
    const team = await this.teamRows(row.id);
    const granted = await this.ctx.projectPermissions(
      principal.userId,
      tenant.id,
      project.id,
    );
    const access = riskAssessmentAccess(
      principal.userId,
      granted,
      row,
      team.flatMap((m) => (m.userId ? [m.userId] : [])),
      project.status === "archived",
    );
    if (!mayView(access, row)) throw new NotFoundError();
    return { row, project, access, team };
  }

  /** T-41, T-101: may this user see the revision now? Used for notification recipients. */
  canSee(
    loaded: Pick<Loaded, "row" | "team">,
  ): (userId: string) => Promise<boolean> {
    return async (userId) => {
      const granted = await this.ctx.projectPermissions(
        userId,
        loaded.row.companyId,
        loaded.row.projectId,
      );
      if (!granted.has("projects.view")) return false;
      return mayView(
        riskAssessmentAccess(
          userId,
          granted,
          loaded.row,
          loaded.team.flatMap((m) => (m.userId ? [m.userId] : [])),
          false,
        ),
        loaded.row,
      );
    };
  }

  /** Draft content changes: header, team, worksheet, files (US-059 – US-062). */
  assertDraftEditor(loaded: Loaded): void {
    if (loaded.access.archived) throw new ProjectArchivedError();
    if (loaded.row.status !== "draft" || loaded.row.cancelledAt !== null)
      throw new RiskAssessmentLockedError();
    if (!loaded.access.editor) throw new NotEditorError();
  }

  /** The revision's version (T-99): stale → 409 CONFLICT. */
  assertVersion(row: RiskAssessmentRow, version: number): void {
    if (row.version !== version) throw new StaleVersionError();
  }

  guard(id: string, version: number): Statement {
    return this.ctx.db
      .select({
        ok: sql<number>`case when ${riskAssessment.version} = ${version} then 1 else json('risk assessment changed') end`,
      })
      .from(riskAssessment)
      .where(eq(riskAssessment.id, id));
  }

  /** Commits a batch led by `guard`; a failed guard becomes a transition or conflict error. */
  async commitGuarded(
    row: RiskAssessmentRow,
    statements: Statement[],
    onGuard: "transition" | "conflict" = "transition",
  ): Promise<void> {
    try {
      await new UnitOfWork(this.ctx.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (isUnique(error, "risk_assessment.series_id"))
        throw new RevisionOpenError();
      if (text.includes("read-only")) throw new RiskAssessmentLockedError();
      if (!text.includes(GUARD)) throw error;
      if (onGuard === "conflict") throw new StaleVersionError();
      const current = await this.ctx.db
        .select({ status: riskAssessment.status })
        .from(riskAssessment)
        .where(eq(riskAssessment.id, row.id))
        .get();
      throw new RiskAssessmentTransitionError(current?.status ?? row.status);
    }
  }

  // ---- People and names ------------------------------------------------------------------

  async people(
    ids: readonly (string | null | undefined)[],
  ): Promise<Map<string, RiskPersonRefDto>> {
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
    rows: readonly RiskAssessmentRow[],
  ): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (const projectId of new Set(rows.map((r) => r.projectId))) {
      const ids = rows
        .filter((r) => r.projectId === projectId)
        .map(placeOf)
        .filter((id): id is string => id !== null);
      if (ids.length === 0) continue;
      const resolved = await this.ctx.places.resolveMany(
        companyId,
        projectId,
        ids,
      );
      for (const [id, place] of resolved)
        result.set(id, place.names.join(" › "));
    }
    return result;
  }

  /** Open revisions per series (for "Rev 2 in progress"). */
  private async openRevisions(
    seriesIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (seriesIds.length === 0) return new Map();
    const rows = await this.ctx.db
      .select({
        seriesId: riskAssessment.seriesId,
        revision: riskAssessment.revision,
      })
      .from(riskAssessment)
      .where(
        and(
          inArray(riskAssessment.seriesId, [...seriesIds]),
          inArray(riskAssessment.status, ["draft", "submitted"]),
          isNull(riskAssessment.cancelledAt),
        ),
      )
      .all();
    return new Map(rows.map((r) => [r.seriesId, r.revision]));
  }

  async summaries(
    tenant: Pick<TenantCompany, "id" | "timeZone">,
    rows: readonly RiskAssessmentRow[],
    projects: ReadonlyMap<string, RiskAssessmentProject>,
    showOpenRevision: (row: RiskAssessmentRow) => boolean = () => false,
  ): Promise<RiskAssessmentSummaryDto[]> {
    if (rows.length === 0) return [];
    const today = this.ctx.today(tenant);
    const [owners, places, open] = await Promise.all([
      this.people(rows.map((r) => r.ownerId)),
      this.placeNames(tenant.id, rows),
      this.openRevisions(
        rows.filter((r) => r.status === "approved").map((r) => r.seriesId),
      ),
    ]);
    return rows.map((row) => {
      const code = projects.get(row.projectId)?.code ?? "";
      const placeId = placeOf(row);
      const openRevision = open.get(row.seriesId);
      return {
        id: row.id,
        seriesId: row.seriesId,
        projectId: row.projectId,
        projectCode: code,
        number: row.number,
        revision: row.revision,
        reference: riskAssessmentReference(code, row.number, row.revision),
        kind: row.kind,
        title: row.title,
        status: row.status,
        underReview: row.status === "submitted" && row.reviewStartedAt !== null,
        cancelled: row.cancelledAt !== null,
        retired: row.retiredAt !== null,
        owner: owners.get(row.ownerId) ?? null,
        placeName: placeId ? (places.get(placeId) ?? null) : null,
        highestInitial: row.highestInitial,
        highestResidual: row.highestResidual,
        reviewDueOn: row.reviewDueOn,
        reviewOverdueDays:
          row.status === "approved" &&
          row.retiredAt === null &&
          row.reviewDueOn !== null &&
          row.reviewDueOn < today
            ? daysBetween(row.reviewDueOn, today)
            : 0,
        openRevision:
          row.status === "approved" &&
          openRevision !== undefined &&
          showOpenRevision(row)
            ? openRevision
            : null,
        approvedAt: row.approvedAt?.getTime() ?? null,
        updatedAt: row.updatedAt.getTime(),
        version: row.version,
      };
    });
  }

  // ---- Worksheet -------------------------------------------------------------------------

  async worksheetRows(assessmentId: string): Promise<WorksheetRows> {
    const [steps, hazards, controls] = await Promise.all([
      this.ctx.db
        .select()
        .from(riskAssessmentStep)
        .where(eq(riskAssessmentStep.assessmentId, assessmentId))
        .orderBy(asc(riskAssessmentStep.position))
        .all(),
      this.ctx.db
        .select()
        .from(riskAssessmentHazard)
        .where(eq(riskAssessmentHazard.assessmentId, assessmentId))
        .orderBy(asc(riskAssessmentHazard.position))
        .all(),
      this.ctx.db
        .select()
        .from(riskAssessmentControl)
        .where(eq(riskAssessmentControl.assessmentId, assessmentId))
        .orderBy(asc(riskAssessmentControl.position))
        .all(),
    ]);
    return { steps, hazards, controls };
  }

  /** Every earlier id of each control (origin chain across revisions, T-102). */
  private async controlLineage(
    controls: readonly RiskAssessmentControlRow[],
  ): Promise<Map<string, string[]>> {
    const lineage = new Map<string, string[]>(controls.map((c) => [c.id, []]));
    let frontier = new Map<string, string>(
      controls.flatMap((c) =>
        c.originId ? [[c.originId, c.id] as const] : [],
      ),
    );
    for (let depth = 0; frontier.size > 0 && depth < 50; depth += 1) {
      for (const [originId, controlId] of frontier)
        lineage.get(controlId)?.push(originId);
      const parents = await this.ctx.db
        .select({
          id: riskAssessmentControl.id,
          originId: riskAssessmentControl.originId,
        })
        .from(riskAssessmentControl)
        .where(inArray(riskAssessmentControl.id, [...frontier.keys()]))
        .all();
      const next = new Map<string, string>();
      for (const parent of parents) {
        const controlId = frontier.get(parent.id);
        if (parent.originId && controlId) next.set(parent.originId, controlId);
      }
      frontier = next;
    }
    return lineage;
  }

  private async controlActions(
    row: RiskAssessmentRow,
    projectCode: string,
    controls: readonly RiskAssessmentControlRow[],
  ): Promise<Map<string, ControlActionDto[]>> {
    const result = new Map<string, ControlActionDto[]>();
    if (controls.length === 0) return result;
    const lineage = await this.controlLineage(controls);
    const owner = new Map<string, { controlId: string; earlier: boolean }>();
    for (const [controlId, earlier] of lineage) {
      owner.set(controlId, { controlId, earlier: false });
      for (const id of earlier) owner.set(id, { controlId, earlier: true });
    }
    const actions = await new ActionDirectory(
      this.ctx.db,
      this.ctx.resolver,
    ).actionsForSource(row.companyId, "risk_assessment", [...owner.keys()]);
    for (const found of actions) {
      const target = owner.get(found.recordId);
      if (!target) continue;
      const list = result.get(target.controlId) ?? [];
      list.push({
        id: found.id,
        reference: `${projectCode}-ACT-${String(found.number).padStart(4, "0")}`,
        status: found.status,
        voided: found.voided,
        earlier: target.earlier,
      });
      result.set(target.controlId, list);
    }
    return result;
  }

  async stepDtos(
    row: RiskAssessmentRow,
    projectCode: string,
    rows: WorksheetRows,
    withActions: boolean,
  ): Promise<WorksheetStepDto[]> {
    const types = await this.hazardTypes.byIds(row.companyId, [
      ...new Set(rows.hazards.map((h) => h.hazardTypeId)),
    ]);
    const responsible = await this.people(
      rows.controls.map((c) => c.responsibleUserId),
    );
    const actions = withActions
      ? await this.controlActions(row, projectCode, rows.controls)
      : new Map<string, ControlActionDto[]>();
    const rating = (
      likelihood: number | null,
      consequence: number | null,
      score: number | null,
      band: RiskBandKey | null,
      label: { en: string; ar?: string | null } | null,
    ) =>
      likelihood !== null &&
      consequence !== null &&
      score !== null &&
      band &&
      label
        ? { likelihood, consequence, score, bandKey: band, bandLabel: label }
        : null;
    return rows.steps.map((step) => ({
      id: step.id,
      title: step.title,
      description: step.description,
      hazards: rows.hazards
        .filter((h) => h.stepId === step.id)
        .map((h) => {
          const type = types.get(h.hazardTypeId);
          return {
            id: h.id,
            hazardTypeId: h.hazardTypeId,
            hazardTypeEn: type?.nameEn ?? null,
            hazardTypeAr: type?.nameAr ?? null,
            description: h.description,
            personsAtRisk: h.personsAtRisk,
            initial: rating(
              h.initialLikelihood,
              h.initialConsequence,
              h.initialScore,
              h.initialBand,
              h.initialBandLabel,
            ),
            residual: rating(
              h.residualLikelihood,
              h.residualConsequence,
              h.residualScore,
              h.residualBand,
              h.residualBandLabel,
            ),
            controls: rows.controls
              .filter((c) => c.hazardId === h.id)
              .map((c): WorksheetControlDto => ({
                id: c.id,
                level: c.level,
                description: c.description,
                status: c.status,
                responsibleUserId: c.responsibleUserId,
                responsibleName: c.responsibleName,
                responsibleDisplay: c.responsibleUserId
                  ? (responsible.get(c.responsibleUserId)?.name ?? null)
                  : c.responsibleName,
                dueKind: c.dueKind,
                dueOn: c.dueOn,
                actions: actions.get(c.id) ?? [],
              })),
          };
        }),
    }));
  }

  // ---- DTO -------------------------------------------------------------------------------

  async fileRows(assessmentId: string): Promise<RiskAssessmentFileRow[]> {
    return this.ctx.db
      .select()
      .from(riskAssessmentFile)
      .where(
        and(
          eq(riskAssessmentFile.assessmentId, assessmentId),
          isNull(riskAssessmentFile.removedAt),
        ),
      )
      .orderBy(asc(riskAssessmentFile.createdAt))
      .all();
  }

  private async fileDtos(
    loaded: Loaded,
    links: readonly RiskAssessmentFileRow[],
  ): Promise<RiskAssessmentFileDto[]> {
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
    const editable =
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
          fileName: found.fileName,
          contentType: found.contentType,
          sizeBytes: found.sizeBytes,
          uploadedBy: uploaders.get(link.createdBy) ?? null,
          uploadedAt: link.createdAt.getTime(),
          canRemove: editable,
        },
      ];
    });
  }

  private teamDtos(
    rows: readonly RiskAssessmentMemberRow[],
  ): RiskTeamMemberDto[] {
    return rows.map((m) => ({
      id: m.id,
      userId: m.userId,
      workforceMemberId: m.workforceMemberId,
      name: m.name,
      company: m.company,
      role: m.role,
    }));
  }

  /** Approvers of the project who aren't excluded (O-192). */
  async eligibleApprovers(
    loaded: Pick<Loaded, "row" | "team">,
  ): Promise<string[]> {
    const { row } = loaded;
    const excluded = new Set<string>([
      row.ownerId,
      ...(row.submittedBy ? [row.submittedBy] : []),
      ...loaded.team.flatMap((m) => (m.userId ? [m.userId] : [])),
    ]);
    const holders = await this.ctx.audience.projectPermissionHolders(
      row.companyId,
      row.projectId,
      "projects.risk_assessments.approve",
      this.ctx.resolver,
    );
    return holders.filter((id) => !excluded.has(id));
  }

  /** O-192: may the caller approve or return? `self`: only through the company-wide fallback. */
  async approverFacts(
    loaded: Loaded,
  ): Promise<{ approver: boolean; self: boolean }> {
    const { row, access } = loaded;
    if (!access.approve) return { approver: false, self: false };
    const excluded =
      row.ownerId === access.userId ||
      row.submittedBy === access.userId ||
      access.team;
    if (!excluded) return { approver: true, self: false };
    const companyWide = (
      await this.ctx.resolver.activeRoles(access.userId)
    ).some(
      (r) =>
        r.companyId === row.companyId &&
        r.scopeLevel === "company" &&
        isCompanyWideRole(r.roleCode),
    );
    if (!companyWide) return { approver: false, self: false };
    const others = await this.eligibleApprovers(loaded);
    return others.length === 0
      ? { approver: true, self: true }
      : { approver: false, self: false };
  }

  async seriesHasOpen(seriesId: string, exceptId?: string): Promise<boolean> {
    const found = await this.ctx.db
      .select({ id: riskAssessment.id })
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.seriesId, seriesId),
          inArray(riskAssessment.status, ["draft", "submitted"]),
          isNull(riskAssessment.cancelledAt),
        ),
      )
      .all();
    return found.some((r) => r.id !== exceptId);
  }

  async toDto(
    tenant: TenantCompany,
    loaded: Loaded,
  ): Promise<RiskAssessmentDto> {
    const { row, project, access } = loaded;
    const [rows, files, current, approverFacts, openInSeries] =
      await Promise.all([
        this.worksheetRows(row.id),
        this.fileRows(row.id),
        this.matrices().currentRow(tenant.id),
        this.approverFacts(loaded),
        this.seriesHasOpen(row.seriesId, row.id),
      ]);
    const pinned = await this.matrixVersion(tenant.id, row.matrixVersion);
    const withActions =
      row.status === "approved" || row.status === "superseded";
    const steps = await this.stepDtos(row, project.code, rows, withActions);
    const [summary] = await this.summaries(
      tenant,
      [row],
      new Map([[project.id, project]]),
      () => mayViewDrafts(access),
    );
    if (!summary) throw new NotFoundError();
    const people = await this.people([
      row.submittedBy,
      row.reviewStartedBy,
      row.returnedBy,
      row.approvedBy,
    ]);
    const cancelled = row.cancelledAt !== null;
    const retired = row.retiredAt !== null;
    const openProject = !access.archived;
    const accepting = ACCEPTING_STATUSES.includes(project.status);
    const transitions = openProject
      ? allowedRiskAssessmentTransitions(row.status, {
          editor: access.editor,
          owner: access.owner,
          submitter: row.submittedBy === access.userId,
          approver: approverFacts.approver,
          manage: access.manage,
          reviewStarted: row.reviewStartedAt !== null,
          cancelled,
          retired,
          openRevision: openInSeries,
        }).filter((t) => accepting || !["submit", "approve"].includes(t))
      : [];
    const accessDto: RiskAssessmentAccessDto = {
      owner: access.owner,
      team: access.team,
      editor: access.editor,
      prepare: access.prepare,
      approve: access.approve,
      manage: access.manage,
      approver: approverFacts.approver,
      selfApproval: approverFacts.self,
    };
    const draft = row.status === "draft" && !cancelled;
    return {
      ...summary,
      scope: row.scope,
      references: row.referencesText,
      areaId: row.areaId,
      locationId: row.locationId,
      workZoneId: row.workZoneId,
      workStartOn: row.workStartOn,
      workEndOn: row.workEndOn,
      matrixVersion: row.matrixVersion,
      currentMatrixVersion: current.versionNo,
      matrixSize: pinned.size,
      team: this.teamDtos(loaded.team),
      files: await this.fileDtos(loaded, files),
      steps,
      readiness: riskAssessmentReadiness(
        steps.length > 0 ? { steps } : { steps: [] },
      ),
      changeNote: row.changeNote,
      copiedFrom: row.copiedFromId,
      submittedAt: row.submittedAt?.getTime() ?? null,
      submittedBy: row.submittedBy
        ? (people.get(row.submittedBy) ?? null)
        : null,
      reviewStartedBy: row.reviewStartedBy
        ? (people.get(row.reviewStartedBy) ?? null)
        : null,
      returnedAt: row.returnedAt?.getTime() ?? null,
      returnedBy: row.returnedBy ? (people.get(row.returnedBy) ?? null) : null,
      returnReason: row.returnReason,
      approvedBy: row.approvedBy ? (people.get(row.approvedBy) ?? null) : null,
      approvalNote: row.approvalNote,
      selfApproved: row.selfApproved,
      cancelReason: row.cancelReason,
      retireReason: row.retireReason,
      supersededAt: row.supersededAt?.getTime() ?? null,
      createdAt: row.createdAt.getTime(),
      access: accessDto,
      transitions,
      canEdit: draft && access.editor && openProject,
      canRevise:
        row.status === "approved" &&
        !retired &&
        !openInSeries &&
        access.prepare &&
        openProject &&
        accepting,
      canRaiseActions:
        row.status === "approved" &&
        !retired &&
        openProject &&
        access.granted.has("projects.actions.create"),
      canChangeReviewDate:
        row.status === "approved" && !retired && access.manage && openProject,
      canTransferOwner:
        isRiskAssessmentOpen(row.status) &&
        !cancelled &&
        access.manage &&
        openProject,
      canComment: !this.commentTarget(loaded).locked,
    };
  }

  async detail(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
  ): Promise<RiskAssessmentDto> {
    return this.toDto(tenant, await this.load(tenant, project, principal, id));
  }

  // ---- Register (PLT-35) and My risk assessments -----------------------------------------

  async counts(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    visibility: SQL | undefined,
  ): Promise<RiskAssessmentCountsDto> {
    const today = this.ctx.today(tenant);
    const row = await this.ctx.db
      .select({
        draft: countIf(riskAssessmentFilter("draft", today)),
        awaiting: countIf(riskAssessmentFilter("awaiting_approval", today)),
        approved: countIf(riskAssessmentFilter("approved", today)),
        overdue: countIf(riskAssessmentFilter("review_overdue", today)),
        high: countIf(riskAssessmentFilter("high_residual", today)),
      })
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.companyId, tenant.id),
          eq(riskAssessment.projectId, project.id),
          isNull(riskAssessment.cancelledAt),
          isNull(riskAssessment.retiredAt),
          inArray(riskAssessment.status, ["draft", "submitted", "approved"]),
          visibility,
        ),
      )
      .get();
    return {
      draft: row?.draft ?? 0,
      awaitingApproval: row?.awaiting ?? 0,
      approved: row?.approved ?? 0,
      reviewOverdue: row?.overdue ?? 0,
      highResidual: row?.high ?? 0,
    };
  }

  async list(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    query: RiskAssessmentListQuery,
  ): Promise<RiskAssessmentPageDto> {
    const granted = await this.ctx.projectPermissions(
      principal.userId,
      tenant.id,
      project.id,
    );
    const visibility = riskAssessmentVisibility(principal.userId, granted);
    const today = this.ctx.today(tenant);
    const { where, order } = riskAssessmentRows(query, {
      company: tenant,
      projectId: project.id,
      userId: principal.userId,
      granted,
      today,
      now: this.ctx.now(),
    });
    const [rows, total] = await Promise.all([
      this.ctx.db
        .select()
        .from(riskAssessment)
        .where(where)
        .orderBy(...order)
        .limit(query.limit)
        .offset(query.offset)
        .all(),
      this.ctx.db
        .select({ n: sql<number>`count(*)` })
        .from(riskAssessment)
        .where(where)
        .get(),
    ]);
    const draftRights =
      granted.has("projects.risk_assessments.prepare") ||
      granted.has("projects.risk_assessments.approve") ||
      granted.has("projects.risk_assessments.manage");
    return {
      items: await this.summaries(
        tenant,
        rows,
        new Map([[project.id, project]]),
        () => draftRights,
      ),
      total: total?.n ?? 0,
      counts: await this.counts(tenant, project, visibility),
      canPrepare:
        ACCEPTING_STATUSES.includes(project.status) &&
        granted.has("projects.risk_assessments.prepare"),
    };
  }

  async mine(
    tenant: TenantCompany,
    principal: Principal,
    query: MyRiskAssessmentsQuery,
    projects: (
      ids: readonly string[],
    ) => Promise<Map<string, RiskAssessmentProject>>,
  ): Promise<MyRiskAssessmentsPageDto> {
    const scope = async (permission: string): Promise<SQL> => {
      const access = await this.ctx.resolver.projectAccess(
        principal.userId,
        tenant.id,
        permission,
      );
      if (access.allProjects) return sql`1`;
      return access.projectIds.length > 0
        ? (inArray(riskAssessment.projectId, access.projectIds) as SQL)
        : sql`0`;
    };
    const [approveScope, manageScope] = await Promise.all([
      scope("projects.risk_assessments.approve"),
      scope("projects.risk_assessments.manage"),
    ]);
    const soon = addIsoDays(
      this.ctx.today(tenant),
      RISK_ASSESSMENT_LIMITS.reviewReminderDays,
    );
    const me = principal.userId;
    const conditionsFor = (tab: MyRiskAssessmentTab) => {
      const common = [eq(riskAssessment.companyId, tenant.id)];
      switch (tab) {
        case "mine":
          return and(
            ...common,
            inArray(riskAssessment.status, ["draft", "submitted"]),
            isNull(riskAssessment.cancelledAt),
            or(eq(riskAssessment.ownerId, me), teamAssessmentIds(me)),
          );
        case "to_approve":
          return and(
            ...common,
            waitsForAssessor(me),
            approveScope,
          );
        case "review_due":
          return and(
            ...common,
            eq(riskAssessment.status, "approved"),
            isNull(riskAssessment.retiredAt),
            sql`${riskAssessment.reviewDueOn} <= ${soon}`,
            or(eq(riskAssessment.ownerId, me), manageScope),
          );
      }
    };
    const count = async (tab: MyRiskAssessmentTab) =>
      (
        await this.ctx.db
          .select({ n: sql<number>`count(*)` })
          .from(riskAssessment)
          .where(conditionsFor(tab))
          .get()
      )?.n ?? 0;
    const rows = await this.ctx.db
      .select()
      .from(riskAssessment)
      .where(conditionsFor(query.tab))
      .orderBy(
        query.tab === "review_due"
          ? asc(riskAssessment.reviewDueOn)
          : desc(riskAssessment.updatedAt),
      )
      .limit(query.limit)
      .offset(query.offset)
      .all();
    const [mineCount, toApprove, reviewDue] = await Promise.all([
      count("mine"),
      count("to_approve"),
      count("review_due"),
    ]);
    const projectMap = await projects([
      ...new Set(rows.map((r) => r.projectId)),
    ]);
    const visible = rows.filter((r) => projectMap.has(r.projectId));
    const counts = {
      mine: mineCount,
      to_approve: toApprove,
      review_due: reviewDue,
    };
    return {
      items: await this.summaries(tenant, visible, projectMap),
      total: counts[query.tab],
      counts,
    };
  }

  /** O-194: approved and superseded assessments of the company the user may read. */
  async copySources(
    tenant: TenantCompany,
    principal: Principal,
    query: CopySourcesQuery,
  ): Promise<CopySourceDto[]> {
    const access = await this.ctx.resolver.projectAccess(
      principal.userId,
      tenant.id,
      "projects.risk_assessments.view",
    );
    if (!access.allProjects && access.projectIds.length === 0) return [];
    const conditions: (SQL | undefined)[] = [
      eq(riskAssessment.companyId, tenant.id),
      inArray(riskAssessment.status, ["approved", "superseded"]),
      access.allProjects
        ? undefined
        : inArray(riskAssessment.projectId, access.projectIds),
    ];
    if (query.kind) conditions.push(eq(riskAssessment.kind, query.kind));
    if (query.search) {
      const number = recordNumberFor("risk_assessment", query.search);
      const text = searchCondition(riskAssessment.searchKey, query.search);
      conditions.push(
        number !== null ? or(eq(riskAssessment.number, number), text) : text,
      );
    }
    const rows = await this.ctx.db
      .select()
      .from(riskAssessment)
      .where(and(...conditions))
      .orderBy(desc(riskAssessment.approvedAt))
      .limit(query.limit)
      .all();
    const facts = await new ProjectDirectory(this.ctx.db).getMany(tenant.id, [
      ...new Set(rows.map((r) => r.projectId)),
    ]);
    return rows.flatMap((row) => {
      const project = facts.get(row.projectId);
      if (!project) return [];
      return [
        {
          id: row.id,
          projectId: row.projectId,
          projectCode: project.code,
          projectName: project.name,
          reference: riskAssessmentReference(
            project.code,
            row.number,
            row.revision,
          ),
          title: row.title,
          kind: row.kind,
          status: row.status,
          highestResidual: row.highestResidual,
        },
      ];
    });
  }

  // ---- Create and copy (US-059) ----------------------------------------------------------

  async placeFields(
    tenant: Pick<TenantCompany, "id">,
    projectId: string,
    selection: PlaceSelection | null | undefined,
    allowInactiveIds: readonly string[] = [],
  ): Promise<{
    areaId: string | null;
    locationId: string | null;
    workZoneId: string | null;
  }> {
    const place = selection ?? {};
    const issues = await this.ctx.places.validateSelection(
      tenant.id,
      projectId,
      place,
      {
        allowInactiveIds,
      },
    );
    if (issues.length > 0) {
      throw new ValidationError(
        issues.map((issue) => ({ ...issue, path: `place.${issue.path}` })),
      );
    }
    return {
      areaId: place.areaId ?? null,
      locationId: place.locationId ?? null,
      workZoneId: place.workZoneId ?? null,
    };
  }

  assertAccepting(project: RiskAssessmentProject): void {
    if (project.status === "archived") throw new ProjectArchivedError();
    if (!ACCEPTING_STATUSES.includes(project.status))
      throw new ProjectNotAcceptingRecordsError(project.status);
  }

  /** Content statements copying a revision into another (Revise and Copy from, T-95, O-194). */
  copyContent(
    source: WorksheetRows,
    targetId: string,
    companyId: string,
    matrix: RiskMatrixVersion,
    sourceSize: number,
    keepOrigin: boolean,
  ): {
    statements: Statement[];
    highestInitial: RiskBandKey | null;
    highestResidual: RiskBandKey | null;
  } {
    const statements: Statement[] = [];
    const stepIds = new Map<string, string>();
    const hazardIds = new Map<string, string>();
    const initialBands: (RiskBandKey | null)[] = [];
    const residualBands: (RiskBandKey | null)[] = [];
    for (const step of source.steps) {
      const id = generateId();
      stepIds.set(step.id, id);
      statements.push(
        this.ctx.db.insert(riskAssessmentStep).values({
          id,
          companyId,
          assessmentId: targetId,
          position: step.position,
          title: step.title,
          description: step.description,
          originId: keepOrigin ? step.id : null,
        }),
      );
    }
    for (const hazard of source.hazards) {
      const stepId = stepIds.get(hazard.stepId);
      if (!stepId) continue;
      const id = generateId();
      hazardIds.set(hazard.id, id);
      const initial = rerateColumns(
        matrix,
        sourceSize,
        hazard.initialLikelihood,
        hazard.initialConsequence,
      );
      const residual = rerateColumns(
        matrix,
        sourceSize,
        hazard.residualLikelihood,
        hazard.residualConsequence,
      );
      initialBands.push(initial.band);
      residualBands.push(residual.band);
      statements.push(
        this.ctx.db.insert(riskAssessmentHazard).values({
          id,
          companyId,
          assessmentId: targetId,
          stepId,
          position: hazard.position,
          hazardTypeId: hazard.hazardTypeId,
          description: hazard.description,
          personsAtRisk: hazard.personsAtRisk,
          ...initialColumns(initial),
          ...residualColumns(residual),
          originId: keepOrigin ? hazard.id : null,
        }),
      );
    }
    for (const control of source.controls) {
      const hazardId = hazardIds.get(control.hazardId);
      if (!hazardId) continue;
      statements.push(
        this.ctx.db.insert(riskAssessmentControl).values({
          id: generateId(),
          companyId,
          assessmentId: targetId,
          hazardId,
          position: control.position,
          level: control.level,
          description: control.description,
          status: control.status,
          responsibleUserId: keepOrigin ? control.responsibleUserId : null,
          responsibleName: keepOrigin
            ? control.responsibleName
            : control.responsibleName,
          dueKind: control.dueKind,
          dueOn: keepOrigin ? control.dueOn : null,
          originId: keepOrigin ? control.id : null,
        }),
      );
    }
    return {
      statements,
      highestInitial: highestBand(initialBands),
      highestResidual: highestBand(residualBands),
    };
  }

  async create(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    input: CreateInput,
  ): Promise<RiskAssessmentDto> {
    this.assertAccepting(project);
    const granted = await this.ctx.projectPermissions(
      principal.userId,
      tenant.id,
      project.id,
    );
    if (!granted.has("projects.risk_assessments.prepare"))
      throw new ForbiddenError();
    await this.hazardTypes.ensureSeeded(tenant.id);
    const matrix = await this.matrices().current(tenant.id);
    const id = generateId();
    const now = new Date(this.ctx.now());
    let header: Pick<
      RiskAssessmentRow,
      | "kind"
      | "title"
      | "scope"
      | "referencesText"
      | "areaId"
      | "locationId"
      | "workZoneId"
      | "workStartOn"
      | "workEndOn"
      | "copiedFromId"
    >;
    let content: Statement[] = [];
    let highestInitial: RiskBandKey | null = null;
    let highestResidual: RiskBandKey | null = null;
    let copiedReference: string | null = null;
    if ("copyFrom" in input) {
      const source = await this.ctx.db
        .select()
        .from(riskAssessment)
        .where(
          and(
            eq(riskAssessment.companyId, tenant.id),
            eq(riskAssessment.id, input.copyFrom),
          ),
        )
        .get();
      if (!source || !["approved", "superseded"].includes(source.status))
        throw new NotFoundError();
      const sourceGranted = await this.ctx.projectPermissions(
        principal.userId,
        tenant.id,
        source.projectId,
      );
      if (
        !sourceGranted.has("projects.view") ||
        !(
          sourceGranted.has("projects.risk_assessments.view") ||
          sourceGranted.has("projects.risk_assessments.prepare")
        )
      )
        throw new NotFoundError();
      const sourceMatrix = await this.matrixVersion(
        tenant.id,
        source.matrixVersion,
      );
      const copied = this.copyContent(
        await this.worksheetRows(source.id),
        id,
        tenant.id,
        matrix,
        sourceMatrix.size,
        false,
      );
      content = copied.statements;
      highestInitial = copied.highestInitial;
      highestResidual = copied.highestResidual;
      const sourceProject = await new ProjectDirectory(this.ctx.db).get(
        tenant.id,
        source.projectId,
      );
      copiedReference = sourceProject
        ? riskAssessmentReference(
            sourceProject.code,
            source.number,
            source.revision,
          )
        : null;
      header = {
        kind: source.kind,
        title: input.title ?? source.title,
        scope: source.scope,
        referencesText: source.referencesText,
        areaId: null,
        locationId: null,
        workZoneId: null,
        workStartOn: null,
        workEndOn: null,
        copiedFromId: source.id,
      };
    } else {
      const place = await this.placeFields(tenant, project.id, input.place);
      header = {
        kind: input.kind,
        title: input.title,
        scope: input.scope,
        referencesText: input.references ?? null,
        ...place,
        workStartOn: input.workStartOn ?? null,
        workEndOn: input.workEndOn ?? null,
        copiedFromId: null,
      };
    }
    await withRecordNumber(RISK_ASSESSMENT_NUMBER_INDEX, async () => {
      const number = await this.ctx.numbers.peek(project.id, "risk_assessment");
      const row: RiskAssessmentRow = {
        id,
        searchKey: "",
        companyId: tenant.id,
        projectId: project.id,
        seriesId: id,
        number,
        revision: 0,
        ...header,
        ownerId: principal.userId,
        status: "draft",
        matrixVersion: matrix.versionNo,
        highestInitial,
        highestResidual,
        changeNote: null,
        submittedAt: null,
        submittedBy: null,
        reviewStartedAt: null,
        reviewStartedBy: null,
        returnedAt: null,
        returnedBy: null,
        returnReason: null,
        approvedAt: null,
        approvedBy: null,
        approvalNote: null,
        selfApproved: false,
        reviewDueOn: null,
        supersededAt: null,
        supersededById: null,
        cancelledAt: null,
        cancelledBy: null,
        cancelReason: null,
        retiredAt: null,
        retiredBy: null,
        retireReason: null,
        version: 1,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      };
      await new UnitOfWork(this.ctx.db)
        .add(
          this.ctx.numbers.claim(project.id, "risk_assessment", number),
          this.ctx.db
            .insert(riskAssessment)
            .values({ ...row, searchKey: normalizeSearchText(row.title) }),
          ...content,
          ...this.ctx.record(principal.userId, row, project, {
            audit: "risk_assessment.created",
            activity: "risk_assessment.created",
            newValue: {
              reference: riskAssessmentReference(project.code, number, 0),
              kind: row.kind,
              copiedFrom: copiedReference,
              matrixVersion: matrix.versionNo,
            },
            snapshot: copiedReference ? { copiedFrom: copiedReference } : {},
          }),
        )
        .commit();
    });
    return this.detail(tenant, project, principal, id);
  }

  // ---- Header, owner, team (US-059) ------------------------------------------------------

  async updateHeader(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    input: HeaderInput,
  ): Promise<RiskAssessmentDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertDraftEditor(loaded);
    const { row } = loaded;
    this.assertVersion(row, input.version);
    const next: Partial<RiskAssessmentRow> = {};
    if (input.kind !== undefined) next.kind = input.kind;
    if (input.title !== undefined) next.title = input.title;
    if (input.scope !== undefined) next.scope = input.scope;
    if (input.references !== undefined) next.referencesText = input.references;
    if (input.workStartOn !== undefined) next.workStartOn = input.workStartOn;
    if (input.workEndOn !== undefined) next.workEndOn = input.workEndOn;
    const start =
      next.workStartOn !== undefined ? next.workStartOn : row.workStartOn;
    const end = next.workEndOn !== undefined ? next.workEndOn : row.workEndOn;
    if (start && end && end < start)
      throw new ValidationError([
        { path: "workEndOn", message: "beforeStart" },
      ]);
    if (input.place !== undefined) {
      Object.assign(
        next,
        await this.placeFields(
          tenant,
          project.id,
          input.place,
          [row.areaId, row.locationId, row.workZoneId].filter(
            (v): v is string => v !== null,
          ),
        ),
      );
    }
    const changed = (Object.keys(next) as (keyof RiskAssessmentRow)[]).filter(
      (key) => next[key] !== row[key],
    );
    if (changed.length === 0) return this.toDto(tenant, loaded);
    const plain = (value: unknown): unknown =>
      value instanceof Date ? value.getTime() : value;
    const before = Object.fromEntries(changed.map((k) => [k, plain(row[k])]));
    const after = Object.fromEntries(
      changed.map((k) => [k, plain({ ...row, ...next }[k])]),
    );
    const now = new Date(this.ctx.now());
    const updated: RiskAssessmentRow = {
      ...row,
      ...next,
      version: row.version + 1,
      updatedAt: now,
      updatedBy: principal.userId,
    };
    await this.commitGuarded(
      row,
      [
        this.guard(row.id, row.version),
        this.ctx.db
          .update(riskAssessment)
          .set({
            ...next,
            searchKey: normalizeSearchText(updated.title),
            version: updated.version,
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(eq(riskAssessment.id, row.id)),
        ...this.ctx.record(principal.userId, updated, project, {
          audit: "risk_assessment.updated",
          activity: "risk_assessment.updated",
          oldValue: before,
          newValue: after,
          changes: { before, after },
        }),
      ],
      "conflict",
    );
    return this.detail(tenant, project, principal, id);
  }

  async setTeam(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    input: TeamInput,
  ): Promise<RiskAssessmentDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertDraftEditor(loaded);
    const { row } = loaded;
    this.assertVersion(row, input.version);
    if (input.members.length > RISK_ASSESSMENT_LIMITS.teamMax)
      throw new RiskAssessmentLimitError(
        "team",
        RISK_ASSESSMENT_LIMITS.teamMax,
      );
    const today = this.ctx.today(tenant);
    const workforce = new WorkforceDirectory(this.ctx.db);
    const userIds = input.members.flatMap((m) => (m.userId ? [m.userId] : []));
    const names = await this.people(userIds);
    const seen = new Set<string>();
    const resolved: {
      userId: string | null;
      workforceMemberId: string | null;
      name: string;
      company: string | null;
      role: string | null;
    }[] = [];
    for (const [index, member] of input.members.entries()) {
      const path = `members.${String(index)}`;
      if (member.userId) {
        if (seen.has(member.userId))
          throw new ValidationError([
            { path: `${path}.userId`, message: "duplicate" },
          ]);
        seen.add(member.userId);
        const granted = await this.ctx.projectPermissions(
          member.userId,
          tenant.id,
          project.id,
        );
        const name = names.get(member.userId)?.name;
        if (!granted.has("projects.view") || !name)
          throw new ValidationError([
            { path: `${path}.userId`, message: "notOnProject" },
          ]);
        resolved.push({
          userId: member.userId,
          workforceMemberId: null,
          name,
          company: member.company ?? null,
          role: member.role ?? null,
        });
      } else if (member.workforceMemberId) {
        if (seen.has(member.workforceMemberId))
          throw new ValidationError([
            { path: `${path}.workforceMemberId`, message: "duplicate" },
          ]);
        seen.add(member.workforceMemberId);
        const availability = await workforce.availability(
          tenant.id,
          member.workforceMemberId,
          project.id,
          today,
        );
        if (!availability || availability.assignmentId === null)
          throw new ValidationError([
            { path: `${path}.workforceMemberId`, message: "notOnProject" },
          ]);
        resolved.push({
          userId: null,
          workforceMemberId: member.workforceMemberId,
          name: availability.member.fullName,
          company: member.company ?? null,
          role: member.role ?? null,
        });
      } else {
        resolved.push({
          userId: null,
          workforceMemberId: null,
          name: member.name ?? "",
          company: member.company ?? null,
          role: member.role ?? null,
        });
      }
    }
    const before = new Set(
      loaded.team.flatMap((m) => (m.userId ? [m.userId] : [])),
    );
    const added = userIds.filter((u) => !before.has(u));
    const now = new Date(this.ctx.now());
    const updated: RiskAssessmentRow = {
      ...row,
      version: row.version + 1,
      updatedAt: now,
      updatedBy: principal.userId,
    };
    const newTeam: RiskAssessmentMemberRow[] = resolved.map((m, position) => ({
      id: generateId(),
      companyId: tenant.id,
      assessmentId: row.id,
      position,
      ...m,
      createdAt: now,
      createdBy: principal.userId,
    }));
    await this.commitGuarded(
      row,
      [
        this.guard(row.id, row.version),
        this.ctx.db
          .update(riskAssessment)
          .set({
            version: updated.version,
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(eq(riskAssessment.id, row.id)),
        this.ctx.db
          .delete(riskAssessmentMember)
          .where(eq(riskAssessmentMember.assessmentId, row.id)),
        ...newTeam.map((m) =>
          this.ctx.db.insert(riskAssessmentMember).values(m),
        ),
        ...this.ctx.record(principal.userId, updated, project, {
          audit: "risk_assessment.team_changed",
          activity: "risk_assessment.team_changed",
          newValue: { members: newTeam.length, usersAdded: added.length },
          snapshot: { counts: { members: newTeam.length } },
        }),
        ...(await this.ctx.notify(
          "risk_assessment.team_added",
          updated,
          project,
          principal.userId,
          added,
          this.canSee({ row: updated, team: newTeam }),
        )),
      ],
      "conflict",
    );
    return this.detail(tenant, project, principal, id);
  }

  // ---- Worksheet (US-060 – US-062) -------------------------------------------------------

  async saveWorksheet(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    input: WorksheetInput,
  ): Promise<RiskAssessmentDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertDraftEditor(loaded);
    const { row } = loaded;
    this.assertVersion(row, input.version);
    const L = RISK_ASSESSMENT_LIMITS;
    if (input.steps.length > L.stepsMax)
      throw new RiskAssessmentLimitError("steps", L.stepsMax);
    const hazardCount = input.steps.reduce((n, s) => n + s.hazards.length, 0);
    if (hazardCount > L.hazardsMax)
      throw new RiskAssessmentLimitError("hazards", L.hazardsMax);
    const current = await this.worksheetRows(row.id);
    const matrix = await this.matrixVersion(tenant.id, row.matrixVersion);
    // Row ids belong to this revision or are new: an id used anywhere else is refused.
    const ids = input.steps.flatMap((s) => [
      s.id,
      ...s.hazards.flatMap((h) => [h.id, ...h.controls.map((c) => c.id)]),
    ]);
    if (new Set(ids).size !== ids.length)
      throw new ValidationError([{ path: "steps", message: "duplicateId" }]);
    const mine = new Set([
      ...current.steps.map((r) => r.id),
      ...current.hazards.map((r) => r.id),
      ...current.controls.map((r) => r.id),
    ]);
    const foreign = ids.filter((rowId) => !mine.has(rowId));
    if (foreign.length > 0) {
      const tables = [
        riskAssessmentStep,
        riskAssessmentHazard,
        riskAssessmentControl,
      ] as const;
      for (const table of tables) {
        const taken = await this.ctx.db
          .select({ id: table.id })
          .from(table)
          .where(inArray(table.id, foreign))
          .limit(1)
          .all();
        if (taken.length > 0)
          throw new ValidationError([{ path: "steps", message: "idTaken" }]);
      }
    }
    // Hazard types: active, or already on this hazard (O-189).
    const types = await this.hazardTypes.byIds(tenant.id, [
      ...new Set(
        input.steps.flatMap((s) => s.hazards.map((h) => h.hazardTypeId)),
      ),
    ]);
    const currentType = new Map(
      current.hazards.map((h) => [h.id, h.hazardTypeId]),
    );
    // Responsible users must be able to view the project.
    const responsibleIds = [
      ...new Set(
        input.steps.flatMap((s) =>
          s.hazards.flatMap((h) =>
            h.controls.flatMap((c) =>
              c.responsibleUserId ? [c.responsibleUserId] : [],
            ),
          ),
        ),
      ),
    ];
    const allowedResponsible = new Set<string>();
    for (const userId of responsibleIds) {
      const granted = await this.ctx.projectPermissions(
        userId,
        tenant.id,
        project.id,
      );
      if (granted.has("projects.view")) allowedResponsible.add(userId);
    }
    const today = this.ctx.today(tenant);
    const steps: RiskAssessmentStepRow[] = [];
    const hazards: RiskAssessmentHazardRow[] = [];
    const controls: RiskAssessmentControlRow[] = [];
    const above: string[] = [];
    const origin = new Map<string, string | null>([
      ...current.steps.map((r) => [r.id, r.originId] as const),
      ...current.hazards.map((r) => [r.id, r.originId] as const),
      ...current.controls.map((r) => [r.id, r.originId] as const),
    ]);
    for (const [s, step] of input.steps.entries()) {
      steps.push({
        id: step.id,
        companyId: tenant.id,
        assessmentId: row.id,
        position: s,
        title: step.title,
        description: step.description ?? null,
        originId: origin.get(step.id) ?? null,
      });
      for (const [h, hazard] of step.hazards.entries()) {
        const path = `steps.${String(s)}.hazards.${String(h)}`;
        const type = types.get(hazard.hazardTypeId);
        if (!type)
          throw new ValidationError([
            { path: `${path}.hazardTypeId`, message: "invalid" },
          ]);
        if (!type.active && currentType.get(hazard.id) !== type.id)
          throw new HazardTypeInactiveError(`${path}.hazardTypeId`);
        const initial = rateColumns(matrix, hazard.initial, `${path}.initial`);
        const residual = rateColumns(
          matrix,
          hazard.residual,
          `${path}.residual`,
        );
        if (
          initial.score !== null &&
          residual.score !== null &&
          residual.score > initial.score
        )
          above.push(hazard.id);
        hazards.push({
          id: hazard.id,
          companyId: tenant.id,
          assessmentId: row.id,
          stepId: step.id,
          position: h,
          hazardTypeId: type.id,
          description: hazard.description,
          personsAtRisk: [...new Set(hazard.personsAtRisk)],
          ...initialColumns(initial),
          ...residualColumns(residual),
          originId: origin.get(hazard.id) ?? null,
        });
        for (const [c, control] of hazard.controls.entries()) {
          const cPath = `${path}.controls.${String(c)}`;
          if (
            control.responsibleUserId &&
            !allowedResponsible.has(control.responsibleUserId)
          )
            throw new ValidationError([
              { path: `${cPath}.responsibleUserId`, message: "notOnProject" },
            ]);
          if (
            control.dueKind === "date" &&
            control.dueOn &&
            control.dueOn < today
          ) {
            const before = current.controls.find((x) => x.id === control.id);
            if (before?.dueOn !== control.dueOn)
              throw new ValidationError([
                { path: `${cPath}.dueOn`, message: "past" },
              ]);
          }
          const additional = control.status === "additional";
          controls.push({
            id: control.id,
            companyId: tenant.id,
            assessmentId: row.id,
            hazardId: hazard.id,
            position: c,
            level: control.level,
            description: control.description,
            status: control.status,
            responsibleUserId: additional
              ? (control.responsibleUserId ?? null)
              : null,
            responsibleName:
              additional && !control.responsibleUserId
                ? (control.responsibleName ?? null)
                : null,
            dueKind: additional ? (control.dueKind ?? null) : null,
            dueOn:
              additional && control.dueKind === "date"
                ? (control.dueOn ?? null)
                : null,
            originId: origin.get(control.id) ?? null,
          });
        }
      }
    }
    if (above.length > 0) throw new ResidualAboveInitialError(above);
    const counts = worksheetDiff(current, { steps, hazards, controls });
    const now = new Date(this.ctx.now());
    const highestInitial = highestBand(hazards.map((h) => h.initialBand));
    const highestResidual = highestBand(hazards.map((h) => h.residualBand));
    const updated: RiskAssessmentRow = {
      ...row,
      highestInitial,
      highestResidual,
      version: row.version + 1,
      updatedAt: now,
      updatedBy: principal.userId,
    };
    await this.commitGuarded(
      row,
      [
        this.guard(row.id, row.version),
        this.ctx.db
          .update(riskAssessment)
          .set({
            highestInitial,
            highestResidual,
            version: updated.version,
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(eq(riskAssessment.id, row.id)),
        this.ctx.db
          .delete(riskAssessmentControl)
          .where(eq(riskAssessmentControl.assessmentId, row.id)),
        this.ctx.db
          .delete(riskAssessmentHazard)
          .where(eq(riskAssessmentHazard.assessmentId, row.id)),
        this.ctx.db
          .delete(riskAssessmentStep)
          .where(eq(riskAssessmentStep.assessmentId, row.id)),
        ...steps.map((r) => this.ctx.db.insert(riskAssessmentStep).values(r)),
        ...hazards.map((r) =>
          this.ctx.db.insert(riskAssessmentHazard).values(r),
        ),
        ...controls.map((r) =>
          this.ctx.db.insert(riskAssessmentControl).values(r),
        ),
        ...this.ctx.record(principal.userId, updated, project, {
          audit: "risk_assessment.worksheet_saved",
          activity: "risk_assessment.worksheet_saved",
          newValue: {
            ...counts,
            steps: steps.length,
            hazards: hazards.length,
            controls: controls.length,
          },
          snapshot: { counts },
        }),
      ],
      "conflict",
    );
    return this.detail(tenant, project, principal, id);
  }

  /** O-195: move a Draft to the current matrix (same size re-scores, else clears). */
  async rerate(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    version: number,
  ): Promise<RiskAssessmentDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertDraftEditor(loaded);
    const { row } = loaded;
    this.assertVersion(row, version);
    const current = await this.matrices().current(tenant.id);
    if (current.versionNo === row.matrixVersion)
      return this.toDto(tenant, loaded);
    const pinned = await this.matrixVersion(tenant.id, row.matrixVersion);
    const rows = await this.worksheetRows(row.id);
    let rescored = 0;
    let cleared = 0;
    const statements: Statement[] = [];
    const initialBands: (RiskBandKey | null)[] = [];
    const residualBands: (RiskBandKey | null)[] = [];
    for (const hazard of rows.hazards) {
      const initial = rerateColumns(
        current,
        pinned.size,
        hazard.initialLikelihood,
        hazard.initialConsequence,
      );
      const residual = rerateColumns(
        current,
        pinned.size,
        hazard.residualLikelihood,
        hazard.residualConsequence,
      );
      for (const [before, after] of [
        [hazard.initialScore, initial.score],
        [hazard.residualScore, residual.score],
      ] as const) {
        if (before === null) continue;
        if (after === null) cleared += 1;
        else rescored += 1;
      }
      initialBands.push(initial.band);
      residualBands.push(residual.band);
      statements.push(
        this.ctx.db
          .update(riskAssessmentHazard)
          .set({ ...initialColumns(initial), ...residualColumns(residual) })
          .where(eq(riskAssessmentHazard.id, hazard.id)),
      );
    }
    const now = new Date(this.ctx.now());
    const updated: RiskAssessmentRow = {
      ...row,
      matrixVersion: current.versionNo,
      highestInitial: highestBand(initialBands),
      highestResidual: highestBand(residualBands),
      version: row.version + 1,
      updatedAt: now,
      updatedBy: principal.userId,
    };
    await this.commitGuarded(
      row,
      [
        this.guard(row.id, row.version),
        this.ctx.db
          .update(riskAssessment)
          .set({
            matrixVersion: updated.matrixVersion,
            highestInitial: updated.highestInitial,
            highestResidual: updated.highestResidual,
            version: updated.version,
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(eq(riskAssessment.id, row.id)),
        ...statements,
        ...this.ctx.record(principal.userId, updated, project, {
          audit: "risk_assessment.rerated",
          activity: "risk_assessment.rerated",
          newValue: {
            from: row.matrixVersion,
            to: current.versionNo,
            rescored,
            cleared,
          },
          snapshot: {
            counts: {
              from: row.matrixVersion,
              to: current.versionNo,
              rescored,
              cleared,
            },
          },
        }),
      ],
      "conflict",
    );
    return this.detail(tenant, project, principal, id);
  }

  // ---- Files (US-059, O-198) -------------------------------------------------------------

  async addFile(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    upload: File,
    caption: string | null,
  ): Promise<RiskAssessmentFileDto> {
    const loaded = await this.load(tenant, project, principal, id);
    this.assertDraftEditor(loaded);
    const links = await this.fileRows(id);
    if (links.length >= RISK_ASSESSMENT_LIMITS.filesMax)
      throw new RiskAssessmentFileLimitError(RISK_ASSESSMENT_LIMITS.filesMax);
    const stored = await this.ctx.files.store({
      companyId: tenant.id,
      category: "risk_assessment_file",
      uploadedBy: principal.userId,
      file: upload,
      beforeWrite: this.ctx.storageCheck(tenant.id),
    });
    const now = new Date(this.ctx.now());
    const linkId = generateId();
    await new UnitOfWork(this.ctx.db)
      .add(
        stored.statement,
        this.ctx.db.insert(riskAssessmentFile).values({
          id: linkId,
          companyId: tenant.id,
          assessmentId: id,
          fileId: stored.row.id,
          caption,
          removedAt: null,
          removedBy: null,
          createdAt: now,
          createdBy: principal.userId,
        }),
        ...this.ctx.record(principal.userId, loaded.row, project, {
          audit: "risk_assessment.file_added",
          activity: "risk_assessment.file_added",
          newValue: {
            size: stored.row.sizeBytes,
            type: stored.row.contentType,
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
    project: RiskAssessmentProject,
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
          .update(riskAssessmentFile)
          .set({
            removedAt: new Date(this.ctx.now()),
            removedBy: principal.userId,
          })
          .where(eq(riskAssessmentFile.id, linkId)),
        ...this.ctx.record(principal.userId, loaded.row, project, {
          audit: "risk_assessment.file_removed",
          activity: "risk_assessment.file_removed",
          oldValue: { fileId: link.fileId },
        }),
      )
      .commit();
  }

  async openFile(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    linkId: string,
  ): Promise<OpenedFile | null> {
    await this.load(tenant, project, principal, id);
    const link = await this.ctx.db
      .select()
      .from(riskAssessmentFile)
      .where(
        and(
          eq(riskAssessmentFile.assessmentId, id),
          eq(riskAssessmentFile.id, linkId),
        ),
      )
      .get();
    if (!link || link.removedAt !== null) return null;
    return this.ctx.files.open(link.fileId, tenant.id);
  }

  // ---- Revisions and comparison (US-063) -------------------------------------------------

  async revisions(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
  ): Promise<RiskAssessmentRevisionDto[]> {
    const { row, access } = await this.load(tenant, project, principal, id);
    const rows = await this.ctx.db
      .select()
      .from(riskAssessment)
      .where(eq(riskAssessment.seriesId, row.seriesId))
      .orderBy(desc(riskAssessment.revision))
      .all();
    const visible: RiskAssessmentRow[] = [];
    for (const r of rows) {
      if (!isDraftLike(r) || mayViewDrafts(access)) {
        visible.push(r);
        continue;
      }
      const team = await this.teamRows(r.id);
      const own = riskAssessmentAccess(
        access.userId,
        access.granted,
        r,
        team.flatMap((m) => (m.userId ? [m.userId] : [])),
        access.archived,
      );
      if (mayView(own, r)) visible.push(r);
    }
    const people = await this.people(
      visible.flatMap((r) => [r.approvedBy, r.ownerId]),
    );
    return visible.map((r) => ({
      id: r.id,
      revision: r.revision,
      status: r.status,
      cancelled: r.cancelledAt !== null,
      retired: r.retiredAt !== null,
      changeNote: r.changeNote,
      createdAt: r.createdAt.getTime(),
      approvedAt: r.approvedAt?.getTime() ?? null,
      approvedBy: r.approvedBy ? (people.get(r.approvedBy) ?? null) : null,
      owner: people.get(r.ownerId) ?? null,
    }));
  }

  async compare(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    withId: string,
  ): Promise<RiskAssessmentCompareDto> {
    const newer = await this.load(tenant, project, principal, id);
    const older = await this.load(tenant, project, principal, withId);
    if (older.row.seriesId !== newer.row.seriesId) throw new NotFoundError();
    const [a, b] = await Promise.all([
      this.worksheetRows(older.row.id),
      this.worksheetRows(newer.row.id),
    ]);
    return {
      from: older.row.revision,
      to: newer.row.revision,
      rows: compareWorksheets(a, b),
    };
  }

  // ---- History and comments (PLT-35, O-200) ----------------------------------------------

  async history(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    before: string | undefined,
  ): Promise<TimelinePageDto> {
    const { row } = await this.load(tenant, project, principal, id);
    const { rows, next } = await this.ctx.activity.listForEntity(
      tenant.id,
      { type: "risk_assessment", id: row.id },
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
      entityType: "risk_assessment",
      entityId: row.id,
      locked:
        !isRiskAssessmentOpen(row.status) ||
        row.cancelledAt !== null ||
        loaded.access.archived,
    };
  }

  async comments(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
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
    const see = this.canSee(loaded);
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
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    body: string,
  ): Promise<CommentDto> {
    const loaded = await this.load(tenant, project, principal, id);
    if (loaded.access.archived) throw new ProjectArchivedError();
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
    const see = this.canSee(loaded);
    const recipients: string[] = [];
    for (const userId of new Set([
      row.ownerId,
      ...loaded.team.flatMap((m) => (m.userId ? [m.userId] : [])),
      ...(row.reviewStartedBy ? [row.reviewStartedBy] : []),
      ...previous.rows.map((r) => r.authorId),
    ])) {
      if (userId !== principal.userId && (await see(userId)))
        recipients.push(userId);
    }
    statements.push(
      ...(await this.ctx.notifications.groupedEntries(
        {
          type: "risk_assessment.comment_added",
          companyId: tenant.id,
          projectId: project.id,
          entityType: "risk_assessment",
          entityId: row.id,
          actorUserId: principal.userId,
          params: this.ctx.params(row, project),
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
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    commentId: string,
    body: string,
  ): Promise<CommentDto> {
    const loaded = await this.load(tenant, project, principal, id);
    if (loaded.access.archived) throw new ProjectArchivedError();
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

/** 409 CONFLICT: the page holds an older version (T-99). */
export class StaleVersionError extends ConflictError {
  constructor() {
    super(
      "Someone else changed this assessment. Reload to see the latest version.",
    );
  }
}

/** What a worksheet save changed (history counts, T-99). */
export function worksheetDiff(
  before: WorksheetRows,
  after: WorksheetRows,
): Record<string, number> {
  const counts = { added: 0, changed: 0, removed: 0, moved: 0 };
  const compare = <T extends { id: string; position: number }>(
    a: readonly T[],
    b: readonly T[],
    parent: (row: T) => string | null,
    content: (row: T) => string,
  ) => {
    const old = new Map(a.map((r) => [r.id, r]));
    const kept = new Set<string>();
    for (const row of b) {
      const prior = old.get(row.id);
      if (!prior) {
        counts.added += 1;
        continue;
      }
      kept.add(row.id);
      if (content(prior) !== content(row)) counts.changed += 1;
      else if (prior.position !== row.position || parent(prior) !== parent(row))
        counts.moved += 1;
    }
    counts.removed += a.filter((r) => !kept.has(r.id)).length;
  };
  compare(
    before.steps,
    after.steps,
    () => null,
    (r) => JSON.stringify([r.title, r.description]),
  );
  compare(
    before.hazards,
    after.hazards,
    (r) => r.stepId,
    (r) =>
      JSON.stringify([
        r.hazardTypeId,
        r.description,
        [...r.personsAtRisk].sort(),
        r.initialLikelihood,
        r.initialConsequence,
        r.residualLikelihood,
        r.residualConsequence,
      ]),
  );
  compare(
    before.controls,
    after.controls,
    (r) => r.hazardId,
    (r) =>
      JSON.stringify([
        r.level,
        r.description,
        r.status,
        r.responsibleUserId,
        r.responsibleName,
        r.dueKind,
        r.dueOn,
      ]),
  );
  return counts;
}

/** US-063: rows added, changed and removed between two revisions, matched by `origin_id`. */
export function compareWorksheets(
  older: WorksheetRows,
  newer: WorksheetRows,
): CompareRowDto[] {
  const rows: CompareRowDto[] = [];
  const stepNo = new Map(newer.steps.map((s, i) => [s.id, i + 1]));
  const hazardNo = new Map<string, string>();
  for (const step of newer.steps) {
    newer.hazards
      .filter((h) => h.stepId === step.id)
      .forEach((h, i) =>
        hazardNo.set(
          h.id,
          `Step ${String(stepNo.get(step.id) ?? 0)} · Hazard ${String(i + 1)}`,
        ),
      );
  }
  const oldStepNo = new Map(older.steps.map((s, i) => [s.id, i + 1]));
  const section = <T extends { id: string; originId: string | null }>(
    kind: CompareRowDto["kind"],
    a: readonly T[],
    b: readonly T[],
    content: (row: T) => string,
    text: (row: T) => string,
    path: (row: T, newerSide: boolean) => string,
  ) => {
    const old = new Map(a.map((r) => [r.id, r]));
    const matched = new Set<string>();
    for (const row of b) {
      const prior = row.originId ? old.get(row.originId) : undefined;
      if (!prior) {
        rows.push({
          kind,
          change: "added",
          path: path(row, true),
          text: text(row),
        });
        continue;
      }
      matched.add(prior.id);
      if (content(prior) !== content(row))
        rows.push({
          kind,
          change: "changed",
          path: path(row, true),
          text: text(row),
        });
    }
    for (const row of a)
      if (!matched.has(row.id))
        rows.push({
          kind,
          change: "removed",
          path: path(row, false),
          text: text(row),
        });
  };
  section(
    "step",
    older.steps,
    newer.steps,
    (r) => JSON.stringify([r.title, r.description]),
    (r) => r.title,
    (r, n) => `Step ${String((n ? stepNo : oldStepNo).get(r.id) ?? 0)}`,
  );
  section(
    "hazard",
    older.hazards,
    newer.hazards,
    (r) =>
      JSON.stringify([
        r.hazardTypeId,
        r.description,
        [...r.personsAtRisk].sort(),
        r.initialLikelihood,
        r.initialConsequence,
        r.residualLikelihood,
        r.residualConsequence,
      ]),
    (r) => r.description,
    (r, n) =>
      n
        ? (hazardNo.get(r.id) ?? "")
        : `Step ${String(oldStepNo.get(r.stepId) ?? 0)}`,
  );
  section(
    "control",
    older.controls,
    newer.controls,
    (r) =>
      JSON.stringify([
        r.level,
        r.description,
        r.status,
        r.responsibleUserId,
        r.responsibleName,
      ]),
    (r) => r.description,
    (r, n) =>
      n
        ? `${hazardNo.get(r.hazardId) ?? ""} · Control ${String(r.position + 1)}`
        : "",
  );
  return rows;
}
