import {
  effectivePermitStatus,
  generateId,
  inActivationWindow,
  latestExtensionEnd,
  type PermitActionRequest,
  type PermitCheckAnswer,
  type PermitConditionDto,
  type PermitDto,
  permitReadiness,
  type PermitReadinessIssue,
  permitReference,
  permitStep,
  type PermitTransitionRequest,
  type ProjectStatus,
} from "@hse/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";

import type { Principal } from "../../core/auth/principal";
import type { TenantCompany } from "../../core/context/tenant";
import { ForbiddenError, ValidationError } from "../../core/errors/app-error";
import { type Statement, UnitOfWork } from "../../database/unit-of-work";
import { ActionContext, ActionEngine, withActionNumber } from "../action";
import { RiskAssessmentDirectory } from "../risk-assessment";
import type { PermitProject } from "./permit-context";
import {
  PermitActivationWindowError,
  PermitDurationError,
  PermitExpiredError,
  PermitExtensionLimitError,
  PermitIncompleteError,
  PermitLockedError,
  PermitNotEditorError,
  PermitNotEligibleApproverError,
  PermitRiskAssessmentNotUsableError,
  PermitSelfApprovalError,
  PermitSuspendedError,
  PermitTransitionError,
} from "./permit.errors";
import {
  permit,
  permitApproval,
  permitExtension,
  type PermitRow,
  permitSuspension,
} from "./permit.schema";
import type { Loaded, PermitService } from "./permit.service";

type TransitionInput = PermitTransitionRequest;

/** US-049 – US-052: review, approval steps, activation, suspension, extension, closure (T-105, T-106). */
export class PermitWorkflow {
  constructor(readonly service: PermitService) {}

  private get ctx() {
    return this.service.ctx;
  }

  private effective(row: PermitRow) {
    return row.endsAt
      ? effectivePermitStatus(
          { status: row.status, endsAt: row.endsAt.getTime() },
          this.ctx.now(),
        )
      : row.status;
  }

  private async controlHolders(row: PermitRow): Promise<string[]> {
    return this.ctx.audience.projectPermissionHolders(
      row.companyId,
      row.projectId,
      "projects.permits.control",
      this.ctx.resolver,
    );
  }

  private people(row: PermitRow): string[] {
    return [
      row.requesterId,
      ...(row.personInChargeId ? [row.personInChargeId] : []),
    ];
  }

  /** T-110: every linked revision must be usable (activation, resume, extension, submit). */
  private async assertLinksUsable(
    tenant: TenantCompany,
    row: PermitRow,
  ): Promise<void> {
    const directory = new RiskAssessmentDirectory(
      this.ctx.db,
      this.ctx.resolver,
    );
    const today = this.ctx.today(tenant);
    const refused: string[] = [];
    for (const link of await this.service.linkRows(row.id)) {
      if (!(await directory.isUsable(tenant.id, link.revisionId, today)))
        refused.push(
          (await directory.describe(tenant.id, link.revisionId))?.reference ??
            link.revisionId,
        );
    }
    if (refused.length > 0)
      throw new PermitRiskAssessmentNotUsableError(refused);
  }

  private async assertSigner(loaded: Loaded): Promise<void> {
    const facts = await this.service.signerFacts(loaded);
    if (facts.signer) return;
    if (facts.block === "excluded") throw new PermitSelfApprovalError();
    if (facts.block === "not_eligible")
      throw new PermitNotEligibleApproverError();
    throw new ForbiddenError();
  }

  // ---- Review start (US-049) -------------------------------------------------------------

  async reviewStart(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
  ): Promise<void> {
    const loaded = await this.service.load(tenant, project, principal, id);
    this.service.assertOpenProject(loaded);
    const { row } = loaded;
    if (
      row.status !== "pending" ||
      row.cancelledAt !== null ||
      row.rejectedAt !== null
    )
      throw new PermitTransitionError(row.status);
    await this.assertSigner(loaded);
    if (row.reviewStartedAt !== null) return;
    await this.service.commitGuarded(row, [
      // No version bump: the signer's page holds this version; withdraw is refused by the label.
      this.ctx.db
        .update(permit)
        .set({
          reviewStartedAt: new Date(this.ctx.now()),
          reviewStartedBy: principal.userId,
        })
        .where(
          and(
            eq(permit.id, row.id),
            eq(permit.status, "pending"),
            isNull(permit.reviewStartedAt),
          ),
        ),
      ...this.ctx.record(principal.userId, this.service.naming(loaded), {
        audit: "permit.review_started",
        activity: "permit.review_started",
        newValue: { step: row.currentStep, round: row.round },
        snapshot: {
          round: row.round,
          ...this.stepSnapshot(loaded, row.currentStep),
        },
      }),
    ]);
  }

  private stepSnapshot(loaded: Pick<Loaded, "content">, index: number) {
    const step = loaded.content.steps[index];
    return step ? { stepNameEn: step.name.en, stepNameAr: step.name.ar } : {};
  }

  // ---- Transitions (T-105) ---------------------------------------------------------------

  async transition(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    input: TransitionInput,
  ): Promise<PermitDto> {
    const loaded = await this.service.load(tenant, project, principal, id);
    this.service.assertOpenProject(loaded);
    const { row } = loaded;
    if (
      row.cancelledAt !== null ||
      row.rejectedAt !== null ||
      row.status === "closed"
    )
      throw new PermitLockedError();
    const step = permitStep(input.to);
    const effective = this.effective(row);
    if (!step.from.includes(effective)) {
      if (effective === "expired" && step.from.includes(row.status))
        throw new PermitExpiredError();
      throw new PermitTransitionError(effective);
    }
    let statements: Statement[];
    switch (input.to) {
      case "submit":
        statements = await this.submit(
          tenant,
          loaded,
          principal,
          input.version,
        );
        break;
      case "withdraw":
        statements = this.withdraw(loaded, principal);
        break;
      case "request_changes":
        statements = await this.requestChanges(loaded, principal, input.reason);
        break;
      case "reject":
        statements = await this.reject(loaded, principal, input.reason);
        break;
      case "approve_step":
        statements = await this.approveStep(loaded, principal, input);
        break;
      case "activate":
        statements = await this.activate(tenant, loaded, principal, input);
        break;
      case "suspend":
        statements = await this.suspend(loaded, principal, input.reason);
        break;
      case "resume":
        statements = await this.resume(tenant, loaded, principal, input);
        break;
      case "extend":
        statements = await this.extend(tenant, loaded, principal, input);
        break;
      case "request_closure":
        statements = await this.requestClosure(
          loaded,
          principal,
          input.note ?? null,
        );
        break;
      case "close":
        statements = await this.close(
          loaded,
          principal,
          input,
          effective === "expired",
        );
        break;
      case "cancel":
        statements = this.cancel(loaded, principal, input.reason);
        break;
    }
    await this.service.commitGuarded(row, statements);
    return this.service.detail(tenant, project, principal, id);
  }

  private async submit(
    tenant: TenantCompany,
    loaded: Loaded,
    principal: Principal,
    version: number,
  ): Promise<Statement[]> {
    const { row, access, project, content } = loaded;
    if (!access.editor) throw new PermitNotEditorError();
    this.service.assertPlanning(project);
    this.service.assertVersion(row, version);
    const issues = await this.service.requestReadiness(loaded);
    if (issues.length > 0) throw new PermitIncompleteError(issues);
    await this.assertLinksUsable(tenant, row);
    const { updated, statements } = this.service.moved(loaded, principal, {
      status: "pending",
      currentStep: 0,
      round: row.round + 1,
      submittedAt: new Date(this.ctx.now()),
      submittedBy: principal.userId,
      reviewStartedAt: null,
      reviewStartedBy: null,
      riskAssessmentAttention: false,
    });
    const naming = { ...this.service.naming(loaded), row: updated };
    statements.push(
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.submitted",
        activity: "permit.submitted",
        newValue: { round: updated.round },
        snapshot: { round: updated.round },
      }),
      ...(await this.ctx.notify(
        "permit.submitted",
        naming,
        principal.userId,
        await this.service.eligibleSigners(updated, content, 0, []),
        this.service.canSee(updated),
        {
          stepNameEn: content.steps[0]?.name.en ?? null,
          stepNameAr: content.steps[0]?.name.ar ?? null,
        },
      )),
    );
    return statements;
  }

  private withdraw(loaded: Loaded, principal: Principal): Statement[] {
    const { row, access } = loaded;
    if (!(access.requester || access.manage)) throw new ForbiddenError();
    if (row.reviewStartedAt !== null)
      throw new PermitTransitionError(row.status);
    const { updated, statements } = this.service.moved(loaded, principal, {
      status: "draft",
      submittedAt: null,
      submittedBy: null,
      currentStep: 0,
    });
    statements.push(
      // A signer may have opened it since this request read the row (fails the batch).
      this.ctx.db
        .select({
          ok: sql<number>`case when ${permit.reviewStartedAt} is null then 1 else json('permit changed') end`,
        })
        .from(permit)
        .where(eq(permit.id, row.id)),
      // The round's approvals no longer count.
      this.ctx.db
        .update(permitApproval)
        .set({ voidedAt: new Date(this.ctx.now()) })
        .where(
          and(
            eq(permitApproval.permitId, row.id),
            eq(permitApproval.round, row.round),
            isNull(permitApproval.voidedAt),
          ),
        ),
      ...this.ctx.record(
        principal.userId,
        { ...this.service.naming(loaded), row: updated },
        {
          audit: "permit.withdrawn",
          activity: "permit.withdrawn",
        },
      ),
    );
    return statements;
  }

  private decisionRow(
    loaded: Loaded,
    principal: Principal,
    decision: "approved" | "changes_requested" | "rejected",
    extra: {
      comment?: string | null;
      conditions?: PermitConditionDto[];
    },
  ) {
    const { row, content } = loaded;
    return this.ctx.db.insert(permitApproval).values({
      id: generateId(),
      companyId: row.companyId,
      permitId: row.id,
      stepKey: content.steps[row.currentStep]?.key ?? "",
      stepIndex: row.currentStep,
      round: row.round,
      decision,
      comment: extra.comment ?? null,
      conditions: extra.conditions ?? [],
      decidedBy: principal.userId,
      decidedAt: new Date(this.ctx.now()),
      voidedAt: null,
    });
  }

  private async requestChanges(
    loaded: Loaded,
    principal: Principal,
    reason: string,
  ): Promise<Statement[]> {
    const { row } = loaded;
    await this.assertSigner(loaded);
    const now = new Date(this.ctx.now());
    const { updated, statements } = this.service.moved(loaded, principal, {
      status: "draft",
      currentStep: 0,
      changesRequestedAt: now,
      changesRequestedBy: principal.userId,
      changesRequestedReason: reason,
      reviewStartedAt: null,
      reviewStartedBy: null,
    });
    const naming = { ...this.service.naming(loaded), row: updated };
    statements.push(
      this.ctx.db
        .update(permitApproval)
        .set({ voidedAt: now })
        .where(
          and(
            eq(permitApproval.permitId, row.id),
            eq(permitApproval.round, row.round),
            isNull(permitApproval.voidedAt),
          ),
        ),
      this.decisionRow(loaded, principal, "changes_requested", {
        comment: reason,
      }),
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.changes_requested",
        activity: "permit.changes_requested",
        newValue: { step: row.currentStep, round: row.round, reason },
        snapshot: {
          reason,
          round: row.round,
          ...this.stepSnapshot(loaded, row.currentStep),
        },
      }),
      ...(await this.ctx.notify(
        "permit.changes_requested",
        naming,
        principal.userId,
        this.people(row),
        this.service.canSee(updated),
        { reason: reason.slice(0, 120) },
      )),
    );
    return statements;
  }

  private async reject(
    loaded: Loaded,
    principal: Principal,
    reason: string,
  ): Promise<Statement[]> {
    const { row } = loaded;
    await this.assertSigner(loaded);
    const { updated, statements } = this.service.moved(loaded, principal, {
      rejectedAt: new Date(this.ctx.now()),
      rejectedBy: principal.userId,
      rejectedReason: reason,
    });
    const naming = { ...this.service.naming(loaded), row: updated };
    statements.push(
      this.decisionRow(loaded, principal, "rejected", { comment: reason }),
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.rejected",
        activity: "permit.rejected",
        newValue: { step: row.currentStep, reason },
        snapshot: { reason, ...this.stepSnapshot(loaded, row.currentStep) },
      }),
      ...(await this.ctx.notify(
        "permit.rejected",
        naming,
        principal.userId,
        this.people(row),
        this.service.canSee(updated),
        { reason: reason.slice(0, 120) },
      )),
    );
    return statements;
  }

  private async approveStep(
    loaded: Loaded,
    principal: Principal,
    input: Extract<TransitionInput, { to: "approve_step" }>,
  ): Promise<Statement[]> {
    const { row, project, content } = loaded;
    await this.assertSigner(loaded);
    this.service.assertPlanning(project);
    this.service.assertVersion(row, input.version);
    if (input.step !== row.currentStep)
      throw new PermitTransitionError(row.status);
    if (row.endsAt && row.endsAt.getTime() <= this.ctx.now())
      throw new PermitExpiredError();
    const conditions: PermitConditionDto[] = (input.conditions ?? []).map(
      (text) => ({ id: generateId(), text }),
    );
    const last = row.currentStep >= content.steps.length - 1;
    const now = new Date(this.ctx.now());
    const { updated, statements } = this.service.moved(
      loaded,
      principal,
      last
        ? {
            status: "approved",
            approvedAt: now,
            reviewStartedAt: null,
            reviewStartedBy: null,
          }
        : {
            currentStep: row.currentStep + 1,
            reviewStartedAt: null,
            reviewStartedBy: null,
          },
    );
    const naming = { ...this.service.naming(loaded), row: updated };
    statements.push(
      this.decisionRow(loaded, principal, "approved", {
        comment: input.comment ?? null,
        conditions,
      }),
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.step_approved",
        activity: "permit.step_approved",
        newValue: {
          step: row.currentStep,
          round: row.round,
          conditions: conditions.map((c) => c.text),
        },
        snapshot: {
          round: row.round,
          counts: { conditions: conditions.length },
          ...this.stepSnapshot(loaded, row.currentStep),
        },
        draft: true,
      }),
    );
    if (last) {
      statements.push(
        ...this.ctx.record(principal.userId, naming, {
          audit: "permit.approved",
          activity: "permit.approved",
          newValue: { round: row.round },
          draft: false,
          at: now.getTime() + 1,
        }),
        ...(await this.ctx.notify(
          "permit.approved",
          naming,
          principal.userId,
          [...this.people(row), ...(await this.controlHolders(row))],
          this.service.canSee(updated),
        )),
      );
    } else {
      const approvals = [
        ...(await this.service.approvalRows(row.id)),
        {
          id: "pending",
          companyId: row.companyId,
          permitId: row.id,
          stepKey: "",
          stepIndex: row.currentStep,
          round: row.round,
          decision: "approved" as const,
          comment: null,
          conditions: [],
          decidedBy: principal.userId,
          decidedAt: now,
          voidedAt: null,
        },
      ];
      const next = content.steps[row.currentStep + 1];
      statements.push(
        ...(await this.ctx.notify(
          "permit.approval_required",
          naming,
          principal.userId,
          await this.service.eligibleSigners(
            updated,
            content,
            row.currentStep + 1,
            approvals,
          ),
          this.service.canSee(updated),
          {
            stepNameEn: next?.name.en ?? null,
            stepNameAr: next?.name.ar ?? null,
          },
        )),
      );
    }
    return statements;
  }

  /** O-216: records a refused activation (a failing reading is kept in History) and throws. */
  private async refuse(
    loaded: Loaded,
    principal: Principal,
    issues: PermitReadinessIssue[],
    answers: readonly PermitCheckAnswer[],
  ): Promise<never> {
    const failed = issues.filter(
      (i) => i.code === "check_failed" || i.code === "reading_out_of_range",
    );
    if (failed.length > 0) {
      await new UnitOfWork(this.ctx.db)
        .add(
          ...this.ctx.record(principal.userId, this.service.naming(loaded), {
            audit: "permit.activation_refused",
            activity: "permit.activation_refused",
            newValue: {
              failed: failed.map((i) => i.key),
              readings: answers
                .filter((a) => a.reading !== null && a.reading !== undefined)
                .map((a) => ({ key: a.key, reading: a.reading })),
            },
            snapshot: { counts: { failed: failed.length } },
          }),
        )
        .commit();
    }
    throw new PermitIncompleteError(issues);
  }

  private async activate(
    tenant: TenantCompany,
    loaded: Loaded,
    principal: Principal,
    input: Extract<TransitionInput, { to: "activate" }>,
  ): Promise<Statement[]> {
    const { row, access, project, content } = loaded;
    if (!access.control) throw new ForbiddenError();
    this.service.assertWorking(project);
    this.service.assertVersion(row, input.version);
    if (
      !row.startsAt ||
      !row.endsAt ||
      !inActivationWindow(
        { startsAt: row.startsAt.getTime(), endsAt: row.endsAt.getTime() },
        this.ctx.now(),
      )
    )
      throw new PermitActivationWindowError();
    const conditions = this.service.conditionsOf(
      row,
      await this.service.approvalRows(row.id),
    );
    const issues = permitReadiness({
      content,
      stage: "activation",
      answers: input.answers,
      now: this.ctx.now(),
      conditionIds: conditions.map((c) => c.id),
      confirmedConditionIds: input.conditionsConfirmed,
      crewBriefed: input.crewBriefed,
    });
    if (issues.length > 0)
      await this.refuse(loaded, principal, issues, input.answers);
    await this.assertLinksUsable(tenant, row);
    const checks = this.service.checkStatements(
      loaded,
      principal,
      "activation",
      "activation",
      input.answers,
    );
    const { updated, statements } = this.service.moved(loaded, principal, {
      status: "active",
      activatedAt: new Date(this.ctx.now()),
      activatedBy: principal.userId,
      activationConfirmations: {
        conditions: [...input.conditionsConfirmed],
        crewBriefed: input.crewBriefed,
      },
    });
    const naming = { ...this.service.naming(loaded), row: updated };
    statements.push(
      ...checks,
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.activated",
        activity: "permit.activated",
        newValue: {
          readings: input.answers
            .filter((a) => a.reading != null)
            .map((a) => ({ key: a.key, reading: a.reading })),
        },
        snapshot: {
          readings: input.answers.filter((a) => a.reading != null).length,
        },
      }),
      ...(await this.ctx.notify(
        "permit.activated",
        naming,
        principal.userId,
        this.people(row),
        this.service.canSee(updated),
      )),
    );
    return statements;
  }

  private async suspend(
    loaded: Loaded,
    principal: Principal,
    reason: string,
  ): Promise<Statement[]> {
    const { row, access } = loaded;
    if (!(access.personInCharge || access.control || access.approve))
      throw new ForbiddenError();
    if (row.suspended) throw new PermitSuspendedError();
    const now = new Date(this.ctx.now());
    const { updated, statements } = this.service.moved(loaded, principal, {
      suspended: true,
    });
    const naming = { ...this.service.naming(loaded), row: updated };
    statements.push(
      this.ctx.db.insert(permitSuspension).values({
        id: generateId(),
        companyId: row.companyId,
        permitId: row.id,
        reason,
        suspendedAt: now,
        suspendedBy: principal.userId,
        resumedAt: null,
        resumedBy: null,
        resumeNote: null,
      }),
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.suspended",
        activity: "permit.suspended",
        newValue: { reason },
        snapshot: { reason },
      }),
      ...(await this.ctx.notify(
        "permit.suspended",
        naming,
        principal.userId,
        this.people(row),
        this.service.canSee(updated),
        {
          reason: reason.slice(0, 120),
        },
      )),
    );
    return statements;
  }

  private async revalidate(
    tenant: TenantCompany,
    loaded: Loaded,
    principal: Principal,
    answers: readonly PermitCheckAnswer[],
  ): Promise<void> {
    const issues = permitReadiness({
      content: loaded.content,
      stage: "revalidation",
      answers,
      now: this.ctx.now(),
    });
    if (issues.length > 0)
      await this.refuse(loaded, principal, issues, answers);
    await this.assertLinksUsable(tenant, loaded.row);
  }

  private async resume(
    tenant: TenantCompany,
    loaded: Loaded,
    principal: Principal,
    input: Extract<TransitionInput, { to: "resume" }>,
  ): Promise<Statement[]> {
    const { row, access, project } = loaded;
    if (!access.control) throw new ForbiddenError();
    if (!row.suspended) throw new PermitTransitionError(row.status);
    this.service.assertWorking(project);
    this.service.assertVersion(row, input.version);
    await this.revalidate(tenant, loaded, principal, input.answers);
    const open = await this.ctx.db
      .select()
      .from(permitSuspension)
      .where(
        and(
          eq(permitSuspension.permitId, row.id),
          isNull(permitSuspension.resumedAt),
        ),
      )
      .orderBy(desc(permitSuspension.suspendedAt))
      .get();
    const count =
      (
        await this.ctx.db
          .select({ n: sql<number>`count(*)` })
          .from(permitSuspension)
          .where(eq(permitSuspension.permitId, row.id))
          .get()
      )?.n ?? 1;
    const now = new Date(this.ctx.now());
    const checks = this.service.checkStatements(
      loaded,
      principal,
      "revalidation",
      `resume-${String(count)}`,
      input.answers,
    );
    const { updated, statements } = this.service.moved(loaded, principal, {
      suspended: false,
    });
    const naming = { ...this.service.naming(loaded), row: updated };
    statements.push(
      ...checks,
      ...(open
        ? [
            this.ctx.db
              .update(permitSuspension)
              .set({
                resumedAt: now,
                resumedBy: principal.userId,
                resumeNote: input.note ?? null,
              })
              .where(eq(permitSuspension.id, open.id)),
          ]
        : []),
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.resumed",
        activity: "permit.resumed",
        newValue: {
          note: input.note ?? null,
          readings: input.answers.filter((a) => a.reading != null).length,
        },
        snapshot: {
          readings: input.answers.filter((a) => a.reading != null).length,
        },
      }),
      ...(await this.ctx.notify(
        "permit.resumed",
        naming,
        principal.userId,
        this.people(row),
        this.service.canSee(updated),
      )),
    );
    return statements;
  }

  private async extend(
    tenant: TenantCompany,
    loaded: Loaded,
    principal: Principal,
    input: Extract<TransitionInput, { to: "extend" }>,
  ): Promise<Statement[]> {
    const { row, access, project, content } = loaded;
    if (!access.control) throw new ForbiddenError();
    if (row.suspended) throw new PermitSuspendedError();
    this.service.assertWorking(project);
    this.service.assertVersion(row, input.version);
    if (!row.endsAt) throw new PermitTransitionError(row.status);
    if (row.extensionCount >= content.validity.maxExtensions)
      throw new PermitExtensionLimitError(content.validity.maxExtensions);
    const current = row.endsAt.getTime();
    if (input.endsAt <= current)
      throw new ValidationError([{ path: "endsAt", message: "notLater" }]);
    if (input.endsAt > latestExtensionEnd(current, content.validity.maxHours))
      throw new PermitDurationError(content.validity.maxHours);
    await this.revalidate(tenant, loaded, principal, input.answers);
    const number = row.extensionCount + 1;
    const checks = this.service.checkStatements(
      loaded,
      principal,
      "revalidation",
      `extension-${String(number)}`,
      input.answers,
    );
    const now = new Date(this.ctx.now());
    const { updated, statements } = this.service.moved(loaded, principal, {
      endsAt: new Date(input.endsAt),
      extensionCount: number,
    });
    const naming = { ...this.service.naming(loaded), row: updated };
    statements.push(
      ...checks,
      this.ctx.db.insert(permitExtension).values({
        id: generateId(),
        companyId: row.companyId,
        permitId: row.id,
        fromEndsAt: row.endsAt,
        toEndsAt: new Date(input.endsAt),
        reason: input.reason,
        extendedBy: principal.userId,
        extendedAt: now,
      }),
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.extended",
        activity: "permit.extended",
        oldValue: { endsAt: current },
        newValue: { endsAt: input.endsAt, reason: input.reason },
        snapshot: { endsAt: input.endsAt, reason: input.reason },
      }),
      ...(await this.ctx.notify(
        "permit.extended",
        naming,
        principal.userId,
        this.people(row),
        this.service.canSee(updated),
      )),
    );
    return statements;
  }

  private async requestClosure(
    loaded: Loaded,
    principal: Principal,
    note: string | null,
  ): Promise<Statement[]> {
    const { row, access } = loaded;
    if (!(access.requester || access.personInCharge))
      throw new ForbiddenError();
    if (row.closureRequestedAt !== null)
      throw new PermitTransitionError(row.status);
    const { updated, statements } = this.service.moved(loaded, principal, {
      closureRequestedAt: new Date(this.ctx.now()),
      closureRequestedBy: principal.userId,
      closureRequestNote: note,
    });
    const naming = { ...this.service.naming(loaded), row: updated };
    statements.push(
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.closure_requested",
        activity: "permit.closure_requested",
        newValue: { note },
      }),
      ...(await this.ctx.notify(
        "permit.closure_requested",
        naming,
        principal.userId,
        await this.controlHolders(row),
        this.service.canSee(updated),
      )),
    );
    return statements;
  }

  private async close(
    loaded: Loaded,
    principal: Principal,
    input: Extract<TransitionInput, { to: "close" }>,
    expired: boolean,
  ): Promise<Statement[]> {
    const { row, access, content } = loaded;
    if (!access.control) throw new ForbiddenError();
    if (row.activatedAt === null) throw new PermitTransitionError(row.status);
    this.service.assertVersion(row, input.version);
    const issues = permitReadiness({
      content,
      stage: "closure",
      answers: input.answers,
      now: this.ctx.now(),
    });
    if (issues.length > 0) throw new PermitIncompleteError(issues);
    const now = new Date(this.ctx.now());
    // Closure checks go in before the status changes: a Closed permit refuses every child row.
    const checks = this.service.checkStatements(
      loaded,
      principal,
      "closure",
      "closure",
      input.answers,
    );
    const moved = this.service.moved(loaded, principal, {
      status: "closed",
      closedAt: now,
      closedBy: principal.userId,
      closingNote: input.note ?? null,
      ...(expired && row.expiredAt === null ? { expiredAt: row.endsAt } : {}),
    });
    const [guard, update] = moved.statements;
    const updated = moved.updated;
    const naming = { ...this.service.naming(loaded), row: updated };
    if (!guard || !update) throw new Error("unreachable");
    return [
      guard,
      ...checks,
      ...(row.suspended
        ? [
            this.ctx.db
              .update(permitSuspension)
              .set({
                resumedAt: now,
                resumedBy: principal.userId,
                resumeNote: null,
              })
              .where(
                and(
                  eq(permitSuspension.permitId, row.id),
                  isNull(permitSuspension.resumedAt),
                ),
              ),
          ]
        : []),
      ...this.ctx.record(principal.userId, naming, {
        audit: "permit.closed",
        activity: "permit.closed",
        newValue: { closeOut: expired, note: input.note ?? null },
        snapshot: expired ? { status: "expired" } : {},
      }),
      ...(await this.ctx.notify(
        "permit.closed",
        naming,
        principal.userId,
        this.people(row),
        this.service.canSee(updated),
      )),
      update,
    ];
  }

  private cancel(
    loaded: Loaded,
    principal: Principal,
    reason: string,
  ): Statement[] {
    const { row, access } = loaded;
    if (!(access.manage || (access.requester && row.status !== "approved")))
      throw new ForbiddenError();
    const { updated, statements } = this.service.moved(loaded, principal, {
      cancelledAt: new Date(this.ctx.now()),
      cancelledBy: principal.userId,
      cancelReason: reason,
    });
    statements.push(
      ...this.ctx.record(
        principal.userId,
        { ...this.service.naming(loaded), row: updated },
        {
          audit: "permit.cancelled",
          activity: "permit.cancelled",
          newValue: { reason },
          snapshot: { reason },
        },
      ),
    );
    return statements;
  }

  // ---- Actions (T-113) -------------------------------------------------------------------

  async raiseAction(
    tenant: TenantCompany,
    project: PermitProject,
    principal: Principal,
    id: string,
    input: PermitActionRequest,
  ): Promise<PermitDto> {
    const loaded = await this.service.load(tenant, project, principal, id);
    this.service.assertOpenProject(loaded);
    const { row, access, template } = loaded;
    if (!access.granted.has("projects.actions.create"))
      throw new ForbiddenError();
    if (
      row.activatedAt === null ||
      !["active", "expired", "closed"].includes(this.effective(row))
    )
      throw new PermitTransitionError(row.status);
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
    const label = `${permitReference(project.code, row.number)} · ${template.nameEn}`;
    await withActionNumber(async () => {
      const prepared = await engine.prepare({
        tenant,
        project: {
          id: project.id,
          code: project.code,
          status: project.status as ProjectStatus,
        },
        source: { module: "permit", recordId: row.id, label },
        type: "corrective",
        priority: input.priority ?? "medium",
        title: input.title,
        description: input.description ?? null,
        ownerId: input.ownerId,
        dueOn: input.dueOn,
        place: {
          areaId: row.areaId,
          locationId: row.locationId,
          workZoneId: row.workZoneId,
        },
        createdBy: principal.userId,
      });
      // The permit itself doesn't change (a Closed permit stays read-only): audit and history only.
      await new UnitOfWork(this.ctx.db)
        .add(
          ...prepared.statements,
          ...this.ctx.record(principal.userId, this.service.naming(loaded), {
            audit: "permit.action_raised",
            activity: "permit.action_raised",
            newValue: { action: prepared.reference },
            snapshot: { actionReference: prepared.reference },
            draft: false,
          }),
        )
        .commit();
    });
    return this.service.detail(tenant, project, principal, id);
  }
}
