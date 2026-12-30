import {
  type confirmPlanRequestSchema,
  type createPlanRequestSchema,
  EMERGENCY_LIMITS,
  type EmergencyPlanDto,
  type EmergencyPlanPageDto,
  EMPTY_PLAN_CONTENT,
  generateId,
  isCompanyWideRole,
  PLAN_WORKFLOW,
  type PlanContent,
  type PlanPlace,
  planReadiness,
  planReviewIssue,
  type planTransitionRequestSchema,
  type savePlanRequestSchema,
} from '@hse/shared';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { z } from 'zod';

import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../core/errors/app-error';
import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import type { OpenedFile } from '../../platform/file-storage';
import {
  type EmergencyContext,
  type EmergencyScope,
  errorText,
  isOpenProject,
} from './emergency-context';
import {
  EmergencyPlanIncompleteError,
  EmergencyPlanLockedError,
  EmergencyPlanOpenError,
  EmergencySelfApprovalError,
} from './emergency.errors';
import { emergencyFile, emergencyPlan, type EmergencyPlanRow } from './emergency.schema';
import { EmergencyRecordService } from './record.service';

type CreateInput = z.output<typeof createPlanRequestSchema>;
type SaveInput = z.output<typeof savePlanRequestSchema>;
type TransitionInput = z.output<typeof planTransitionRequestSchema>;
type ConfirmInput = z.output<typeof confirmPlanRequestSchema>;

export function approvedPlan(
  db: Database,
  companyId: string,
  projectId: string,
): Promise<EmergencyPlanRow | undefined> {
  return db
    .select()
    .from(emergencyPlan)
    .where(
      and(
        eq(emergencyPlan.companyId, companyId),
        eq(emergencyPlan.projectId, projectId),
        eq(emergencyPlan.status, 'approved'),
      ),
    )
    .get();
}

/** FR-7: the revision that applied at a moment, also when it was replaced since. */
export function planInForceAt(
  db: Database,
  companyId: string,
  projectId: string,
  at: Date,
): Promise<EmergencyPlanRow | undefined> {
  return db
    .select()
    .from(emergencyPlan)
    .where(
      and(
        eq(emergencyPlan.companyId, companyId),
        eq(emergencyPlan.projectId, projectId),
        inArray(emergencyPlan.status, ['approved', 'superseded']),
        lte(emergencyPlan.approvedAt, at),
        or(isNull(emergencyPlan.supersededAt), gt(emergencyPlan.supersededAt, at)),
      ),
    )
    .orderBy(desc(emergencyPlan.revision))
    .limit(1)
    .get();
}

/** US-107 (T-147): one approved and at most one open revision per project. */
export class PlanService {
  readonly records: EmergencyRecordService;

  constructor(private readonly ctx: EmergencyContext) {
    this.records = new EmergencyRecordService(ctx);
  }

  private rows(scope: EmergencyScope): Promise<EmergencyPlanRow[]> {
    return this.ctx.db
      .select()
      .from(emergencyPlan)
      .where(
        and(
          eq(emergencyPlan.companyId, scope.tenant.id),
          eq(emergencyPlan.projectId, scope.project.id),
        ),
      )
      .orderBy(desc(emergencyPlan.revision))
      .all();
  }

  /** Drafts and submitted revisions are for writers and approvers only. */
  private seesOpen({ access }: EmergencyScope): boolean {
    return access.manage || access.approve;
  }

  async openSummary(scope: EmergencyScope) {
    if (!this.seesOpen(scope)) return null;
    const row = (await this.rows(scope)).find((r) => ['draft', 'submitted'].includes(r.status));
    return row ? { id: row.id, revision: row.revision, status: row.status } : null;
  }

  async page(scope: EmergencyScope): Promise<EmergencyPlanPageDto> {
    const rows = await this.rows(scope);
    const approved = rows.find((r) => r.status === 'approved');
    const open = rows.find((r) => r.status === 'draft' || r.status === 'submitted');
    return {
      approved: approved ? await this.toDto(scope, approved) : null,
      open: open && this.seesOpen(scope) ? await this.toDto(scope, open) : null,
      earlier: rows.flatMap((r) =>
        r.status === 'superseded' && r.approvedAt && r.supersededAt
          ? [
              {
                id: r.id,
                revision: r.revision,
                approvedAt: r.approvedAt.getTime(),
                supersededAt: r.supersededAt.getTime(),
              },
            ]
          : [],
      ),
      canCreate: !open && scope.access.manage && isOpenProject(scope.project.status),
    };
  }

  private async load(scope: EmergencyScope, id: string): Promise<EmergencyPlanRow> {
    const row = (await this.rows(scope)).find((r) => r.id === id);
    if (!row || (['draft', 'submitted'].includes(row.status) && !this.seesOpen(scope)))
      throw new NotFoundError();
    return row;
  }

  async detail(scope: EmergencyScope, id: string): Promise<EmergencyPlanDto> {
    return this.toDto(scope, await this.load(scope, id));
  }

  /** The content with the names of its places, as the page and the offline pack show it. */
  async contentDto(
    scope: Pick<EmergencyScope, 'tenant' | 'project'>,
    content: PlanContent,
  ): Promise<EmergencyPlanDto['content']> {
    const nameOf = await this.ctx.placeNames(
      scope,
      content.assemblyPoints.map((p) => p.place),
    );
    return {
      ...content,
      assemblyPoints: content.assemblyPoints.map((p) => ({ ...p, placeName: nameOf(p.place) })),
    };
  }

  /** O-192: an author approves only through a company-wide role, when nobody else can. */
  private async approverFacts(
    scope: EmergencyScope,
    row: EmergencyPlanRow,
  ): Promise<{ may: boolean; self: boolean }> {
    const { access, tenant, principal } = scope;
    if (!access.approve) return { may: false, self: false };
    if (!row.editorIds.includes(principal.userId)) return { may: true, self: false };
    const companyWide = (await this.ctx.resolver.activeRoles(principal.userId)).some(
      (r) =>
        r.companyId === tenant.id && r.scopeLevel === 'company' && isCompanyWideRole(r.roleCode),
    );
    const alone = companyWide && (await this.otherApprovers(scope, row)).length === 0;
    return { may: alone, self: alone };
  }

  private async otherApprovers(
    scope: Pick<EmergencyScope, 'tenant' | 'project'>,
    row: EmergencyPlanRow,
  ): Promise<string[]> {
    const holders = await this.ctx.holders(
      scope.tenant.id,
      scope.project.id,
      'projects.emergency.approve',
    );
    return holders.filter((id) => !row.editorIds.includes(id));
  }

  private async toDto(scope: EmergencyScope, row: EmergencyPlanRow): Promise<EmergencyPlanDto> {
    const { access, principal, project, tenant } = scope;
    const [content, files, person, approver] = await Promise.all([
      this.contentDto(scope, row.content),
      this.records.files(tenant.id, row.id),
      this.ctx.people([row.createdBy, row.submittedBy, row.approvedBy]),
      this.approverFacts(scope, row),
    ]);
    const open = isOpenProject(project.status);
    const draft = open && row.status === 'draft' && access.manage;
    const submitted = open && row.status === 'submitted';
    const insider = this.seesOpen(scope);
    return {
      id: row.id,
      revision: row.revision,
      status: row.status,
      language: row.language,
      content,
      changeNote: row.changeNote,
      fireIntervalMonths: row.fireIntervalMonths,
      evacuationIntervalMonths: row.evacuationIntervalMonths,
      reviewOn: row.reviewOn,
      reviewOverdue:
        row.status === 'approved' && row.reviewOn !== null && row.reviewOn < this.ctx.today(tenant),
      createdBy: insider ? person(row.createdBy) : null,
      submittedBy: insider ? person(row.submittedBy) : null,
      submittedAt: insider ? (row.submittedAt?.getTime() ?? null) : null,
      returnReason: row.status === 'draft' ? row.returnReason : null,
      approvedBy: person(row.approvedBy),
      approvedAt: row.approvedAt?.getTime() ?? null,
      selfApproved: row.selfApproved,
      supersededAt: row.supersededAt?.getTime() ?? null,
      files,
      missing: ['draft', 'submitted'].includes(row.status) ? planReadiness(row) : [],
      can: {
        edit: draft,
        submit: draft,
        withdraw: submitted && (access.manage || row.submittedBy === principal.userId),
        return: submitted && access.approve,
        approve: submitted && approver.may,
        approveBlockedAsAuthor: submitted && access.approve && !approver.may,
        discard: draft && row.submittedAt === null,
        confirm: open && row.status === 'approved' && approver.may,
      },
      version: row.version,
    };
  }

  // ---- Writing ---------------------------------------------------------------------------

  private entity(row: Pick<EmergencyPlanRow, 'id'>) {
    return { type: 'emergency_plan', id: row.id } as const;
  }

  private bump(
    scope: EmergencyScope,
    row: EmergencyPlanRow,
    values: Partial<EmergencyPlanRow> = {},
  ): Statement[] {
    return [
      this.ctx.db
        .select({
          ok: sql<number>`case when ${emergencyPlan.version} = ${row.version} and ${emergencyPlan.status} = ${row.status} then 1 else json('plan changed') end`,
        })
        .from(emergencyPlan)
        .where(eq(emergencyPlan.id, row.id)),
      this.ctx.db
        .update(emergencyPlan)
        .set({
          ...values,
          version: row.version + 1,
          updatedAt: this.ctx.now(),
          updatedBy: scope.principal.userId,
        })
        .where(eq(emergencyPlan.id, row.id)),
    ];
  }

  private assertVersion(row: EmergencyPlanRow, version: number): void {
    if (row.version !== version)
      throw new ConflictError('Someone else changed this plan. Reload to see the latest version.');
  }

  async create(scope: EmergencyScope, input: CreateInput): Promise<EmergencyPlanDto> {
    this.ctx.assertMay(scope, scope.access.manage);
    const rows = await this.rows(scope);
    if (rows.some((r) => ['draft', 'submitted'].includes(r.status)))
      throw new EmergencyPlanOpenError();
    const base = rows.find((r) => r.status === 'approved');
    const by = scope.principal.userId;
    const now = this.ctx.now();
    const id = generateId();
    const revision = rows.length === 0 ? 0 : Math.max(...rows.map((r) => r.revision)) + 1;
    const files = base ? await this.records.fileRows(base.id) : [];
    try {
      await this.ctx.commit(
        this.ctx.db.insert(emergencyPlan).values({
          id,
          companyId: scope.tenant.id,
          projectId: scope.project.id,
          revision,
          status: 'draft',
          language: base?.language ?? input.language ?? 'en',
          content: base?.content ?? EMPTY_PLAN_CONTENT,
          changeNote: null,
          fireIntervalMonths: base?.fireIntervalMonths ?? EMERGENCY_LIMITS.intervalDefault,
          evacuationIntervalMonths:
            base?.evacuationIntervalMonths ?? EMERGENCY_LIMITS.intervalDefault,
          reviewOn: null,
          editorIds: [by],
          version: 1,
          createdAt: now,
          createdBy: by,
          updatedAt: now,
          updatedBy: by,
        }),
        ...files.map((f) => this.records.linkFile(scope.tenant.id, 'plan', id, f.fileId, by)),
        ...this.ctx.record(scope, { type: 'emergency_plan', id }, 'emergency_plan.created', {
          newValue: { revision },
          snapshot: { planRevision: revision },
        }),
      );
    } catch (error) {
      if (errorText(error).includes('UNIQUE')) throw new EmergencyPlanOpenError();
      throw error;
    }
    return this.detail(scope, id);
  }

  private async loadDraft(scope: EmergencyScope, id: string): Promise<EmergencyPlanRow> {
    const row = await this.load(scope, id);
    this.ctx.assertMay(scope, scope.access.manage);
    if (row.status !== 'draft') throw new EmergencyPlanLockedError();
    return row;
  }

  private async checkContent(
    scope: EmergencyScope,
    row: EmergencyPlanRow,
    content: PlanContent,
  ): Promise<void> {
    for (const part of ['assemblyPoints', 'scenarios'] as const) {
      const keys = content[part].map((item) => item.key);
      if (new Set(keys).size !== keys.length)
        throw new ValidationError([{ path: `content.${part}`, message: 'invalid' }]);
    }
    const before = new Map<string, PlanPlace | null>(
      row.content.assemblyPoints.map((p) => [p.key, p.place]),
    );
    for (const [index, point] of content.assemblyPoints.entries())
      if (point.place)
        await this.ctx.checkPlace(
          scope,
          point.place,
          `content.assemblyPoints.${String(index)}.place`,
          before.get(point.key) ?? null,
        );
  }

  async save(scope: EmergencyScope, id: string, input: SaveInput): Promise<EmergencyPlanDto> {
    const row = await this.loadDraft(scope, id);
    this.assertVersion(row, input.version);
    await this.checkContent(scope, row, input.content);
    const values = {
      language: input.language,
      content: input.content,
      changeNote: input.changeNote ?? null,
      fireIntervalMonths: input.fireIntervalMonths,
      evacuationIntervalMonths: input.evacuationIntervalMonths,
    };
    const before = {
      language: row.language,
      content: row.content,
      changeNote: row.changeNote,
      fireIntervalMonths: row.fireIntervalMonths,
      evacuationIntervalMonths: row.evacuationIntervalMonths,
    };
    if (JSON.stringify(values) === JSON.stringify(before)) return this.toDto(scope, row);
    await this.ctx.commit(
      ...this.bump(scope, row, { ...values, editorIds: withEditor(row, scope.principal.userId) }),
      ...this.ctx.record(scope, this.entity(row), 'emergency_plan.updated', {
        newValue: {
          revision: row.revision,
          language: values.language,
          assemblyPoints: values.content.assemblyPoints.length,
          scenarios: values.content.scenarios.map((s) => s.title),
        },
        snapshot: { planRevision: row.revision },
      }),
    );
    return this.detail(scope, id);
  }

  async discard(scope: EmergencyScope, id: string): Promise<void> {
    const row = await this.loadDraft(scope, id);
    if (row.submittedAt) throw new EmergencyPlanLockedError();
    const [draftFiles, others] = await Promise.all([
      this.ctx.db.select().from(emergencyFile).where(eq(emergencyFile.ownerId, id)).all(),
      this.ctx.db
        .select({ fileId: emergencyFile.fileId })
        .from(emergencyFile)
        .where(
          and(eq(emergencyFile.companyId, scope.tenant.id), sql`${emergencyFile.ownerId} <> ${id}`),
        )
        .all(),
    ]);
    const kept = new Set(others.map((f) => f.fileId));
    await this.ctx.commit(
      this.ctx.db.delete(emergencyFile).where(eq(emergencyFile.ownerId, id)),
      this.ctx.db.delete(emergencyPlan).where(eq(emergencyPlan.id, id)),
      // Files no other revision links to go with the draft.
      ...draftFiles
        .filter((f) => !kept.has(f.fileId))
        .map((f) => this.ctx.files.remove(f.fileId, scope.principal.userId)),
      ...this.ctx.record(scope, this.entity(row), 'emergency_plan.discarded', {
        oldValue: { revision: row.revision },
        snapshot: { planRevision: row.revision },
      }),
    );
  }

  async transition(
    scope: EmergencyScope,
    id: string,
    input: TransitionInput,
  ): Promise<EmergencyPlanDto> {
    const row = await this.load(scope, id);
    const { access, principal, tenant } = scope;
    const step = PLAN_WORKFLOW[input.transition];
    this.ctx.assertMay(
      scope,
      access[step.actor] || (input.transition === 'withdraw' && row.submittedBy === principal.userId),
    );
    if (row.status !== step.from) throw new EmergencyPlanLockedError();
    this.assertVersion(row, input.version);
    const params = { planRevision: row.revision };
    const by = principal.userId;
    const now = this.ctx.now();
    const entity = this.entity(row);
    const statements: Statement[] = [];
    if (input.transition === 'submit') {
      const missing = planReadiness(row);
      if (missing.length > 0) throw new EmergencyPlanIncompleteError(missing);
      const editorIds = withEditor(row, by);
      statements.push(
        ...this.bump(scope, row, {
          status: 'submitted',
          submittedAt: now,
          submittedBy: by,
          returnedAt: null,
          returnedBy: null,
          returnReason: null,
          editorIds,
        }),
        ...this.ctx.record(scope, entity, 'emergency_plan.submitted', { snapshot: params }),
        ...(await this.ctx.notify(
          scope,
          entity,
          'emergency.plan_submitted',
          await this.otherApprovers(scope, { ...row, editorIds }),
          params,
          (a) => a.approve,
        )),
      );
    } else if (input.transition === 'withdraw') {
      statements.push(
        ...this.bump(scope, row, { status: 'draft' }),
        ...this.ctx.record(scope, entity, 'emergency_plan.withdrawn', { snapshot: params }),
      );
    } else if (input.transition === 'return') {
      statements.push(
        ...this.bump(scope, row, {
          status: 'draft',
          returnedAt: now,
          returnedBy: by,
          returnReason: input.reason,
        }),
        ...this.ctx.record(scope, entity, 'emergency_plan.returned', {
          newValue: { reason: input.reason },
          snapshot: { ...params, reason: input.reason },
        }),
        ...(await this.ctx.notify(
          scope,
          entity,
          'emergency.plan_returned',
          row.editorIds,
          params,
          (a) => a.manage || a.approve,
        )),
      );
    } else {
      const approver = await this.approverFacts(scope, row);
      if (!approver.may) throw new EmergencySelfApprovalError();
      const missing = planReadiness(row);
      if (missing.length > 0) throw new EmergencyPlanIncompleteError(missing);
      this.assertReview(scope, input.reviewOn);
      const previous = await approvedPlan(this.ctx.db, tenant.id, scope.project.id);
      if (previous)
        statements.push(
          this.ctx.db
            .update(emergencyPlan)
            .set({
              status: 'superseded',
              supersededAt: now,
              version: previous.version + 1,
              updatedAt: now,
              updatedBy: by,
            })
            .where(eq(emergencyPlan.id, previous.id)),
          ...this.ctx.record(scope, this.entity(previous), 'emergency_plan.superseded', {
            snapshot: { planRevision: previous.revision },
          }),
        );
      statements.push(
        ...this.bump(scope, row, {
          status: 'approved',
          approvedAt: now,
          approvedBy: by,
          selfApproved: approver.self,
          reviewOn: input.reviewOn,
        }),
        ...this.ctx.record(scope, entity, 'emergency_plan.approved', {
          newValue: { reviewOn: input.reviewOn, selfApproved: approver.self },
          snapshot: params,
        }),
        ...(await this.ctx.notify(
          scope,
          entity,
          'emergency.plan_approved',
          await this.ctx.holders(tenant.id, scope.project.id, 'projects.emergency.view'),
          params,
        )),
      );
    }
    await this.ctx.commit(...statements);
    // The submitter without `.manage` may not see the draft they withdrew.
    return this.toDto(scope, (await this.rows(scope)).find((r) => r.id === id) ?? row);
  }

  private assertReview(scope: EmergencyScope, reviewOn: string): void {
    const issue = planReviewIssue(reviewOn, this.ctx.today(scope.tenant));
    if (issue) throw new ValidationError([{ path: 'reviewOn', message: issue }]);
  }

  /** "Confirm without changes": a new review date with a note, no new revision. */
  async confirm(scope: EmergencyScope, id: string, input: ConfirmInput): Promise<EmergencyPlanDto> {
    const row = await this.load(scope, id);
    this.ctx.assertMay(scope, scope.access.approve);
    if (row.status !== 'approved') throw new EmergencyPlanLockedError();
    if (!(await this.approverFacts(scope, row)).may) throw new EmergencySelfApprovalError();
    this.assertVersion(row, input.version);
    this.assertReview(scope, input.reviewOn);
    await this.ctx.commit(
      ...this.bump(scope, row, { reviewOn: input.reviewOn }),
      ...this.ctx.record(scope, this.entity(row), 'emergency_plan.confirmed', {
        oldValue: { reviewOn: row.reviewOn },
        newValue: { reviewOn: input.reviewOn, note: input.note },
        changes: { before: { reviewOn: row.reviewOn }, after: { reviewOn: input.reviewOn } },
        snapshot: { planRevision: row.revision, reason: input.note },
      }),
    );
    return this.detail(scope, id);
  }

  // ---- Files -----------------------------------------------------------------------------

  private async fileOwner(scope: EmergencyScope, id: string) {
    const row = await this.loadDraft(scope, id);
    return {
      kind: 'plan' as const,
      id,
      touch: this.bump(scope, row, { editorIds: withEditor(row, scope.principal.userId) }),
    };
  }

  async addFile(scope: EmergencyScope, id: string, file: File): Promise<EmergencyPlanDto> {
    await this.records.addFile(scope, await this.fileOwner(scope, id), file);
    return this.detail(scope, id);
  }

  async removeFile(scope: EmergencyScope, id: string, fileId: string): Promise<EmergencyPlanDto> {
    await this.records.removeFile(scope, await this.fileOwner(scope, id), fileId);
    return this.detail(scope, id);
  }

  async openFile(scope: EmergencyScope, id: string, fileId: string): Promise<OpenedFile | null> {
    await this.load(scope, id);
    return this.records.open(scope.tenant.id, id, fileId);
  }

  /** O-301: the day the project's first plan was approved. */
  async firstApprovedAt(companyId: string, projectId: string): Promise<number | null> {
    const row = await this.ctx.db
      .select({ at: emergencyPlan.approvedAt })
      .from(emergencyPlan)
      .where(
        and(
          eq(emergencyPlan.companyId, companyId),
          eq(emergencyPlan.projectId, projectId),
          isNotNull(emergencyPlan.approvedAt),
        ),
      )
      .orderBy(asc(emergencyPlan.approvedAt))
      .limit(1)
      .get();
    return row?.at?.getTime() ?? null;
  }
}

function withEditor(row: EmergencyPlanRow, userId: string): string[] {
  return row.editorIds.includes(userId) ? row.editorIds : [...row.editorIds, userId];
}
