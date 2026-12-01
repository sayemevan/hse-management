import {
  type controlActionRequestSchema,
  generateId,
  isRiskAssessmentOpen,
  type ProjectStatus,
  reviewDateIssue,
  type reviewDateRequestSchema,
  RISK_ASSESSMENT_LIMITS,
  riskAssessmentReadiness,
  riskAssessmentReference,
  riskAssessmentStep,
  type riskAssessmentTransitionRequestSchema,
  type RiskAssessmentDto,
  type transferOwnerRequestSchema,
  zonedIsoDate,
} from "@hse/shared";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import type { z } from "zod";

import type { Principal } from "../../core/auth/principal";
import type { TenantCompany } from "../../core/context/tenant";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../core/errors/app-error";
import type { Statement } from "../../database/unit-of-work";
import { ActionContext, ActionEngine, withActionNumber } from "../action";
import { ProjectArchivedError } from "../project";
import type { RiskAssessmentProject } from "./risk-assessment-context";
import {
  ApprovalNoteRequiredError,
  NotEditorError,
  ResidualCriticalError,
  RevisionOpenError,
  RiskAssessmentIncompleteError,
  RiskAssessmentLockedError,
  RiskAssessmentTransitionError,
  SelfApprovalError,
} from "./risk-assessment.errors";
import {
  riskAssessment,
  riskAssessmentFile,
  riskAssessmentMember,
  type RiskAssessmentRow,
} from "./risk-assessment.schema";
import {
  type Loaded,
  type RiskAssessmentService,
  type WorksheetRows,
} from "./risk-assessment.service";
import { riskAssessmentUsages } from "./risk-assessment-usage";

type TransitionInput = z.output<typeof riskAssessmentTransitionRequestSchema>;
type ReviewDateInput = z.output<typeof reviewDateRequestSchema>;
type OwnerInput = z.output<typeof transferOwnerRequestSchema>;
type ControlActionInput = z.output<typeof controlActionRequestSchema>;

/** Readiness from stored rows (T-97, the same function as the page). */
export function readinessOf(rows: WorksheetRows) {
  return riskAssessmentReadiness({
    steps: rows.steps.map((step) => ({
      id: step.id,
      hazards: rows.hazards
        .filter((h) => h.stepId === step.id)
        .map((h) => ({
          id: h.id,
          initial:
            h.initialLikelihood !== null && h.initialConsequence !== null
              ? {
                  likelihood: h.initialLikelihood,
                  consequence: h.initialConsequence,
                }
              : null,
          residual:
            h.residualLikelihood !== null && h.residualConsequence !== null
              ? {
                  likelihood: h.residualLikelihood,
                  consequence: h.residualConsequence,
                }
              : null,
          controls: rows.controls
            .filter((c) => c.hazardId === h.id)
            .map((c) => ({
              id: c.id,
              status: c.status,
              responsibleUserId: c.responsibleUserId,
              responsibleName: c.responsibleName,
            })),
        })),
    })),
  });
}

/** US-063: review, submit, return, approve, cancel, retire, revise; US-062 actions (T-96, T-102). */
export class RiskAssessmentWorkflow {
  constructor(readonly service: RiskAssessmentService) {}

  private get ctx() {
    return this.service.ctx;
  }

  private teamUsers(loaded: Pick<Loaded, "team">): string[] {
    return loaded.team.flatMap((m) => (m.userId ? [m.userId] : []));
  }

  private assertOpenProject(loaded: Loaded): void {
    if (loaded.access.archived) throw new ProjectArchivedError();
  }

  /** O-199: approvers of the project; company-wide roles only if no project member can approve. */
  private async approverRecipients(loaded: Loaded): Promise<string[]> {
    const eligible = await this.service.eligibleApprovers(loaded);
    const projectMembers = new Set(
      (
        await this.ctx.audience.projectRoles(
          loaded.row.companyId,
          loaded.row.projectId,
        )
      ).map((r) => r.userId),
    );
    const onProject = eligible.filter((id) => projectMembers.has(id));
    return onProject.length > 0 ? onProject : eligible;
  }

  private moved(
    loaded: Loaded,
    principal: Principal,
    next: Partial<RiskAssessmentRow>,
  ): { updated: RiskAssessmentRow; statements: Statement[] } {
    const { row } = loaded;
    const now = new Date(this.ctx.now());
    const updated: RiskAssessmentRow = {
      ...row,
      ...next,
      version: row.version + 1,
      updatedAt: now,
      updatedBy: principal.userId,
    };
    return {
      updated,
      statements: [
        this.service.guard(row.id, row.version),
        this.ctx.db
          .update(riskAssessment)
          .set({
            ...next,
            version: updated.version,
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(
            and(
              eq(riskAssessment.id, row.id),
              eq(riskAssessment.status, row.status),
            ),
          ),
      ],
    };
  }

  // ---- Review start (US-063) -------------------------------------------------------------

  async reviewStart(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
  ): Promise<void> {
    const loaded = await this.service.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    const { row } = loaded;
    if (row.status !== "submitted" || row.cancelledAt !== null)
      throw new RiskAssessmentTransitionError(row.status);
    const facts = await this.service.approverFacts(loaded);
    if (!facts.approver) {
      if (loaded.access.approve) throw new SelfApprovalError();
      throw new ForbiddenError();
    }
    if (row.reviewStartedAt !== null) return;
    const now = new Date(this.ctx.now());
    await this.service.commitGuarded(row, [
      // No version bump: the approver's page holds this version; withdraw is refused by the label.
      this.ctx.db
        .update(riskAssessment)
        .set({ reviewStartedAt: now, reviewStartedBy: principal.userId })
        .where(
          and(
            eq(riskAssessment.id, row.id),
            eq(riskAssessment.status, "submitted"),
            isNull(riskAssessment.reviewStartedAt),
          ),
        ),
      ...this.ctx.record(principal.userId, row, project, {
        audit: "risk_assessment.review_started",
        activity: "risk_assessment.review_started",
      }),
    ]);
  }

  // ---- Transitions (T-96) ----------------------------------------------------------------

  async transition(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    input: TransitionInput,
  ): Promise<RiskAssessmentDto> {
    const loaded = await this.service.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    const { row } = loaded;
    const step = riskAssessmentStep(input.to);
    if (row.cancelledAt !== null || row.retiredAt !== null)
      throw new RiskAssessmentLockedError();
    if (!step.from.includes(row.status))
      throw new RiskAssessmentTransitionError(row.status);
    let statements: Statement[];
    switch (input.to) {
      case "submit":
        statements = await this.submit(loaded, principal, input);
        break;
      case "withdraw":
        statements = this.withdraw(loaded, principal);
        break;
      case "return":
        statements = await this.returnToDraft(loaded, principal, input.reason);
        break;
      case "approve":
        statements = await this.approve(tenant, loaded, principal, input);
        break;
      case "cancel":
        statements = this.cancel(loaded, principal, input.reason);
        break;
      case "retire":
        statements = await this.retire(loaded, principal, input.reason);
        break;
    }
    await this.service.commitGuarded(row, statements);
    return this.service.detail(tenant, project, principal, id);
  }

  private async submit(
    loaded: Loaded,
    principal: Principal,
    input: Extract<TransitionInput, { to: "submit" }>,
  ): Promise<Statement[]> {
    const { row, access, project } = loaded;
    if (!access.editor) throw new NotEditorError();
    this.service.assertAccepting(project);
    this.service.assertVersion(row, input.version);
    const issues = readinessOf(await this.service.worksheetRows(row.id));
    if (issues.length > 0) throw new RiskAssessmentIncompleteError(issues);
    const changeNote = input.changeNote ?? row.changeNote;
    if (
      row.revision > 0 &&
      (!changeNote || changeNote.length < RISK_ASSESSMENT_LIMITS.changeNoteMin)
    )
      throw new ValidationError([{ path: "changeNote", message: "required" }]);
    const { updated, statements } = this.moved(loaded, principal, {
      status: "submitted",
      submittedAt: new Date(this.ctx.now()),
      submittedBy: principal.userId,
      reviewStartedAt: null,
      reviewStartedBy: null,
      returnedAt: null,
      returnedBy: null,
      returnReason: null,
      changeNote: row.revision > 0 ? changeNote : row.changeNote,
    });
    const after: Loaded = { ...loaded, row: updated };
    statements.push(
      ...this.ctx.record(principal.userId, updated, project, {
        audit: "risk_assessment.submitted",
        activity: "risk_assessment.submitted",
        newValue: {
          highestInitial: row.highestInitial,
          highestResidual: row.highestResidual,
        },
      }),
      ...(await this.ctx.notify(
        "risk_assessment.submitted",
        updated,
        project,
        principal.userId,
        await this.approverRecipients(after),
        this.service.canSee(after),
      )),
    );
    return statements;
  }

  private withdraw(loaded: Loaded, principal: Principal): Statement[] {
    const { row, access, project } = loaded;
    if (!(row.submittedBy === access.userId || access.manage))
      throw new ForbiddenError();
    if (row.reviewStartedAt !== null)
      throw new RiskAssessmentTransitionError(row.status);
    const { updated, statements } = this.moved(loaded, principal, {
      status: "draft",
      submittedAt: null,
      submittedBy: null,
    });
    statements.push(
      // The approver may have opened it since this request read the row (fails the batch).
      this.ctx.db
        .select({
          ok: sql<number>`case when ${riskAssessment.reviewStartedAt} is null then 1 else json('risk assessment changed') end`,
        })
        .from(riskAssessment)
        .where(eq(riskAssessment.id, row.id)),
      ...this.ctx.record(principal.userId, updated, project, {
        audit: "risk_assessment.withdrawn",
        activity: "risk_assessment.withdrawn",
      }),
    );
    return statements;
  }

  private async assertApprover(loaded: Loaded): Promise<{ self: boolean }> {
    const facts = await this.service.approverFacts(loaded);
    if (!facts.approver) {
      if (loaded.access.approve) throw new SelfApprovalError();
      throw new ForbiddenError();
    }
    return { self: facts.self };
  }

  private async returnToDraft(
    loaded: Loaded,
    principal: Principal,
    reason: string,
  ): Promise<Statement[]> {
    const { project } = loaded;
    await this.assertApprover(loaded);
    const now = new Date(this.ctx.now());
    const { updated, statements } = this.moved(loaded, principal, {
      status: "draft",
      returnedAt: now,
      returnedBy: principal.userId,
      returnReason: reason,
      reviewStartedAt: null,
      reviewStartedBy: null,
    });
    const after: Loaded = { ...loaded, row: updated };
    statements.push(
      ...this.ctx.record(principal.userId, updated, project, {
        audit: "risk_assessment.returned",
        activity: "risk_assessment.returned",
        newValue: { reason },
        snapshot: { reason },
      }),
      ...(await this.ctx.notify(
        "risk_assessment.returned",
        updated,
        project,
        principal.userId,
        [updated.ownerId, ...this.teamUsers(loaded)],
        this.service.canSee(after),
      )),
    );
    return statements;
  }

  private async approve(
    tenant: TenantCompany,
    loaded: Loaded,
    principal: Principal,
    input: Extract<TransitionInput, { to: "approve" }>,
  ): Promise<Statement[]> {
    const { row, project } = loaded;
    const { self } = await this.assertApprover(loaded);
    this.service.assertAccepting(project);
    this.service.assertVersion(row, input.version);
    const rows = await this.service.worksheetRows(row.id);
    const issues = readinessOf(rows);
    if (issues.length > 0) throw new RiskAssessmentIncompleteError(issues);
    const critical = rows.hazards
      .filter((h) => h.residualBand === "critical")
      .map((h) => h.id);
    if (critical.length > 0) throw new ResidualCriticalError(critical);
    const note = input.note ?? null;
    if (
      row.highestResidual === "high" ||
      rows.hazards.some((h) => h.residualBand === "high")
    ) {
      if (!note || note.length < RISK_ASSESSMENT_LIMITS.approvalNoteMin)
        throw new ApprovalNoteRequiredError();
    }
    const today = zonedIsoDate(this.ctx.now(), tenant.timeZone);
    const dateIssue = reviewDateIssue(today, input.reviewDueOn);
    if (dateIssue)
      throw new ValidationError([{ path: "reviewDueOn", message: dateIssue }]);
    const now = new Date(this.ctx.now());
    const { updated, statements } = this.moved(loaded, principal, {
      status: "approved",
      approvedAt: now,
      approvedBy: principal.userId,
      approvalNote: note,
      selfApproved: self,
      reviewDueOn: input.reviewDueOn,
    });
    statements.push(
      ...this.ctx.record(principal.userId, updated, project, {
        audit: "risk_assessment.approved",
        activity: "risk_assessment.approved",
        newValue: {
          reviewDueOn: input.reviewDueOn,
          highestInitial: row.highestInitial,
          highestResidual: row.highestResidual,
          selfApproved: self,
        },
        snapshot: { reviewDueOn: input.reviewDueOn },
        draft: false,
      }),
    );
    // T-95: the previous approved revision is superseded in the same batch.
    const previous = await this.ctx.db
      .select()
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.seriesId, row.seriesId),
          eq(riskAssessment.status, "approved"),
          ne(riskAssessment.id, row.id),
        ),
      )
      .all();
    for (const old of previous) {
      const superseded: RiskAssessmentRow = {
        ...old,
        status: "superseded",
        supersededAt: now,
        supersededById: row.id,
        version: old.version + 1,
        updatedAt: now,
        updatedBy: principal.userId,
      };
      statements.push(
        this.ctx.db
          .update(riskAssessment)
          .set({
            status: "superseded",
            supersededAt: now,
            supersededById: row.id,
            version: superseded.version,
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(
            and(
              eq(riskAssessment.id, old.id),
              eq(riskAssessment.status, "approved"),
            ),
          ),
        ...this.ctx.record(principal.userId, superseded, project, {
          audit: "risk_assessment.superseded",
          activity: "risk_assessment.superseded",
          newValue: {
            by: riskAssessmentReference(project.code, row.number, row.revision),
          },
          snapshot: { revision: row.revision },
          draft: false,
          at: now.getTime() + 1,
        }),
      );
      for (const usage of riskAssessmentUsages()) {
        if (usage.onSuperseded)
          statements.push(
            ...(await usage.onSuperseded({
              db: this.ctx.db,
              revisionId: old.id,
              by: row.id,
            })),
          );
      }
    }
    const after: Loaded = { ...loaded, row: updated };
    statements.push(
      ...(await this.ctx.notify(
        "risk_assessment.approved",
        updated,
        project,
        principal.userId,
        [updated.ownerId, ...this.teamUsers(loaded)],
        this.service.canSee(after),
      )),
    );
    return statements;
  }

  private cancel(
    loaded: Loaded,
    principal: Principal,
    reason: string,
  ): Statement[] {
    const { row, access, project } = loaded;
    if (!(access.manage || (access.owner && row.status === "draft")))
      throw new ForbiddenError();
    const { updated, statements } = this.moved(loaded, principal, {
      cancelledAt: new Date(this.ctx.now()),
      cancelledBy: principal.userId,
      cancelReason: reason,
    });
    statements.push(
      ...this.ctx.record(principal.userId, updated, project, {
        audit: "risk_assessment.cancelled",
        activity: "risk_assessment.cancelled",
        newValue: { reason },
        snapshot: { reason },
      }),
    );
    return statements;
  }

  private async retire(
    loaded: Loaded,
    principal: Principal,
    reason: string,
  ): Promise<Statement[]> {
    const { row, access, project } = loaded;
    if (!access.manage) throw new ForbiddenError();
    if (await this.service.seriesHasOpen(row.seriesId, row.id))
      throw new RevisionOpenError();
    const { updated, statements } = this.moved(loaded, principal, {
      retiredAt: new Date(this.ctx.now()),
      retiredBy: principal.userId,
      retireReason: reason,
    });
    statements.push(
      ...this.ctx.record(principal.userId, updated, project, {
        audit: "risk_assessment.retired",
        activity: "risk_assessment.retired",
        newValue: { reason },
        snapshot: { reason },
        draft: false,
      }),
    );
    for (const usage of riskAssessmentUsages()) {
      if (usage.onRetired)
        statements.push(
          ...(await usage.onRetired({ db: this.ctx.db, revisionId: row.id })),
        );
    }
    return statements;
  }

  // ---- Revise (O-185) --------------------------------------------------------------------

  async revise(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
  ): Promise<RiskAssessmentDto> {
    const loaded = await this.service.load(tenant, project, principal, id);
    const { row, access } = loaded;
    this.service.assertAccepting(project);
    if (!access.prepare) throw new ForbiddenError();
    if (row.status !== "approved" || row.retiredAt !== null)
      throw new RiskAssessmentTransitionError(row.status);
    if (await this.service.seriesHasOpen(row.seriesId))
      throw new RevisionOpenError();
    const last = await this.ctx.db
      .select({ revision: riskAssessment.revision })
      .from(riskAssessment)
      .where(eq(riskAssessment.seriesId, row.seriesId))
      .orderBy(desc(riskAssessment.revision))
      .limit(1)
      .get();
    const revision = (last?.revision ?? row.revision) + 1;
    const matrix = await this.service.matrices().current(tenant.id);
    const pinned = await this.service.matrixVersion(
      tenant.id,
      row.matrixVersion,
    );
    const newId = generateId();
    const copied = this.service.copyContent(
      await this.service.worksheetRows(row.id),
      newId,
      tenant.id,
      matrix,
      pinned.size,
      true,
    );
    const now = new Date(this.ctx.now());
    const next: RiskAssessmentRow = {
      ...row,
      id: newId,
      revision,
      ownerId: principal.userId,
      status: "draft",
      matrixVersion: matrix.versionNo,
      highestInitial: copied.highestInitial,
      highestResidual: copied.highestResidual,
      copiedFromId: row.id,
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
    const files = await this.service.fileRows(row.id);
    await this.service.commitGuarded(row, [
      this.ctx.db.insert(riskAssessment).values(next),
      ...copied.statements,
      ...loaded.team.map((m) =>
        this.ctx.db.insert(riskAssessmentMember).values({
          ...m,
          id: generateId(),
          assessmentId: newId,
          createdAt: now,
          createdBy: principal.userId,
        }),
      ),
      ...files.map((f) =>
        this.ctx.db.insert(riskAssessmentFile).values({
          ...f,
          id: generateId(),
          assessmentId: newId,
          createdAt: now,
          createdBy: principal.userId,
        }),
      ),
      ...this.ctx.record(principal.userId, next, project, {
        audit: "risk_assessment.revised",
        activity: "risk_assessment.revised",
        newValue: {
          from: riskAssessmentReference(project.code, row.number, row.revision),
          matrixVersion: matrix.versionNo,
        },
        snapshot: { revision: row.revision },
      }),
    ]);
    return this.service.detail(tenant, project, principal, newId);
  }

  // ---- Review date, owner (O-193, US-059) ------------------------------------------------

  async changeReviewDate(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    input: ReviewDateInput,
  ): Promise<RiskAssessmentDto> {
    const loaded = await this.service.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    const { row, access } = loaded;
    if (!access.manage) throw new ForbiddenError();
    if (row.status !== "approved" || row.retiredAt !== null)
      throw new RiskAssessmentTransitionError(row.status);
    const approvedOn = zonedIsoDate(
      row.approvedAt?.getTime() ?? this.ctx.now(),
      tenant.timeZone,
    );
    const today = this.ctx.today(tenant);
    const issue = reviewDateIssue(approvedOn, input.reviewDueOn);
    if (issue || input.reviewDueOn < today)
      throw new ValidationError([
        { path: "reviewDueOn", message: issue ?? "past" },
      ]);
    const { updated, statements } = this.moved(loaded, principal, {
      reviewDueOn: input.reviewDueOn,
    });
    statements.push(
      ...this.ctx.record(principal.userId, updated, project, {
        audit: "risk_assessment.review_date_changed",
        activity: "risk_assessment.review_date_changed",
        oldValue: { reviewDueOn: row.reviewDueOn },
        newValue: { reviewDueOn: input.reviewDueOn, reason: input.reason },
        snapshot: { reviewDueOn: input.reviewDueOn, reason: input.reason },
        draft: false,
      }),
    );
    await this.service.commitGuarded(row, statements);
    return this.service.detail(tenant, project, principal, id);
  }

  async transferOwner(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    input: OwnerInput,
  ): Promise<RiskAssessmentDto> {
    const loaded = await this.service.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    const { row, access } = loaded;
    if (!access.manage) throw new ForbiddenError();
    if (!isRiskAssessmentOpen(row.status) || row.cancelledAt !== null)
      throw new RiskAssessmentLockedError();
    if (input.ownerId === row.ownerId)
      return this.service.toDto(tenant, loaded);
    const granted = await this.ctx.projectPermissions(
      input.ownerId,
      tenant.id,
      project.id,
    );
    if (
      !granted.has("projects.view") ||
      !granted.has("projects.risk_assessments.prepare")
    )
      throw new ValidationError([{ path: "ownerId", message: "notEligible" }]);
    const { updated, statements } = this.moved(loaded, principal, {
      ownerId: input.ownerId,
    });
    const after: Loaded = { ...loaded, row: updated };
    statements.push(
      ...this.ctx.record(principal.userId, updated, project, {
        audit: "risk_assessment.owner_transferred",
        activity: "risk_assessment.owner_transferred",
        oldValue: { ownerId: row.ownerId },
        newValue: { ownerId: input.ownerId, reason: input.reason },
        snapshot: { reason: input.reason },
      }),
      ...(await this.ctx.notify(
        "risk_assessment.team_added",
        updated,
        project,
        principal.userId,
        [input.ownerId],
        this.service.canSee(after),
      )),
    );
    await this.service.commitGuarded(row, statements);
    return this.service.detail(tenant, project, principal, id);
  }

  // ---- Actions from additional controls (US-062, O-203, T-102) ---------------------------

  async raiseControlAction(
    tenant: TenantCompany,
    project: RiskAssessmentProject,
    principal: Principal,
    id: string,
    controlId: string,
    input: ControlActionInput,
  ): Promise<RiskAssessmentDto> {
    const loaded = await this.service.load(tenant, project, principal, id);
    this.assertOpenProject(loaded);
    const { row, access } = loaded;
    if (!access.granted.has("projects.actions.create"))
      throw new ForbiddenError();
    if (row.status !== "approved" || row.retiredAt !== null)
      throw new RiskAssessmentTransitionError(row.status);
    const rows = await this.service.worksheetRows(row.id);
    const control = rows.controls.find((c) => c.id === controlId);
    if (!control) throw new NotFoundError();
    if (control.status !== "additional")
      throw new RiskAssessmentTransitionError(row.status);
    if (!this.ctx.deps.bucket)
      throw new Error("Actions need the full request context");
    const engine = new ActionEngine(
      new ActionContext({
        db: this.ctx.db,
        meta: this.ctx.deps.meta,
        clock: this.ctx.deps.clock,
        bucket: this.ctx.deps.bucket,
        resolver: this.ctx.resolver,
      }),
    );
    const label = controlLabel(project.code, row, rows, controlId);
    const today = this.ctx.today(tenant);
    await withActionNumber(async () => {
      const prepared = await engine.prepare({
        tenant,
        project: {
          id: project.id,
          code: project.code,
          status: project.status as ProjectStatus,
        },
        source: { module: "risk_assessment", recordId: control.id, label },
        type: "preventive",
        priority: input.priority ?? priorityFor(rows, control.hazardId),
        title: input.title,
        description: input.description ?? control.description,
        ownerId: input.ownerId,
        dueOn: input.dueOn < today ? today : input.dueOn,
        place: {
          areaId: row.areaId,
          locationId: row.locationId,
          workZoneId: row.workZoneId,
        },
        createdBy: principal.userId,
      });
      await this.service.commitGuarded(row, [
        ...prepared.statements,
        ...this.ctx.record(principal.userId, row, project, {
          audit: "risk_assessment.action_raised",
          activity: "risk_assessment.action_raised",
          newValue: { controlId: control.id, action: prepared.reference },
          snapshot: { actionReference: prepared.reference, control: label },
          draft: false,
        }),
      ]);
    });
    return this.service.detail(tenant, project, principal, id);
  }
}

/** "RMX-02-RA-0003 Rev 1 · Step 2 · Control 3" (T-102). */
export function controlLabel(
  projectCode: string,
  row: Pick<RiskAssessmentRow, "number" | "revision">,
  rows: WorksheetRows,
  controlId: string,
): string {
  const reference = riskAssessmentReference(
    projectCode,
    row.number,
    row.revision,
  );
  const control = rows.controls.find((c) => c.id === controlId);
  const hazard = control
    ? rows.hazards.find((h) => h.id === control.hazardId)
    : undefined;
  const stepIndex = hazard
    ? rows.steps.findIndex((s) => s.id === hazard.stepId)
    : -1;
  if (!control || stepIndex < 0) return reference;
  const controlIndex = rows.controls
    .filter((c) => c.hazardId === control.hazardId)
    .findIndex((c) => c.id === control.id);
  return `${reference} · Step ${String(stepIndex + 1)} · Control ${String(controlIndex + 1)}`;
}

function priorityFor(
  rows: WorksheetRows,
  hazardId: string,
): "low" | "medium" | "high" | "critical" {
  const band = rows.hazards.find((h) => h.id === hazardId)?.initialBand;
  return band ?? "medium";
}
