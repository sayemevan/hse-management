import {
  EMERGENCY_LIMITS,
  type EmergencyFileDto,
  type EmergencyOwner,
  generateId,
  type ImprovementDto,
  type ImprovementFacts,
  improvementAnswered,
  type improvementRequestSchema,
  type recordActionRequestSchema,
  type updateImprovementRequestSchema,
} from '@hse/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { z } from 'zod';

import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/app-error';
import type { Statement } from '../../database/unit-of-work';
import type { OpenedFile } from '../../platform/file-storage';
import { ActionContext, ActionDirectory, ActionEngine, withActionNumber } from '../action';
import type { EmergencyContext, EmergencyEvent, EmergencyScope } from './emergency-context';
import { EmergencyFileLimitError, EmergencyImprovementLimitError } from './emergency.errors';
import {
  emergencyFile,
  type EmergencyFileRow,
  emergencyImprovement,
  type EmergencyImprovementRow,
} from './emergency.schema';

type Text = z.output<typeof improvementRequestSchema>;
type Update = z.output<typeof updateImprovementRequestSchema>;
type ActionInput = z.output<typeof recordActionRequestSchema>;

/** A drill or response being changed, after its own checks. */
export interface OwnerRecord {
  kind: 'drill' | 'response';
  id: string;
  reference: string;
  place: { areaId: string | null; locationId: string | null; workZoneId: string | null };
  /** Marks the record as changed: a close that read the old state fails. */
  touch: Statement;
}

const entityOf = (owner: { kind: EmergencyOwner; id: string }) =>
  ({ type: `emergency_${owner.kind}`, id: owner.id }) as const;

export function improvementLabel(reference: string, seq: number): string {
  return `${reference} · Improvement ${String(seq)}`;
}

/** What drills and responses share: improvements with their actions (T-57), and files. */
export class EmergencyRecordService {
  constructor(private readonly ctx: EmergencyContext) {}

  // ---- Improvements ------------------------------------------------------------------------

  private rows(ownerId: string): Promise<EmergencyImprovementRow[]> {
    return this.ctx.db
      .select()
      .from(emergencyImprovement)
      .where(eq(emergencyImprovement.ownerId, ownerId))
      .orderBy(asc(emergencyImprovement.seq))
      .all();
  }

  async improvements(
    scope: Pick<EmergencyScope, 'tenant' | 'project'>,
    ownerId: string,
  ): Promise<{ items: ImprovementDto[]; facts: ImprovementFacts[] }> {
    const { tenant, project } = scope;
    const rows = await this.rows(ownerId);
    const actions = await new ActionDirectory(this.ctx.db, this.ctx.resolver).actionsForSource(
      tenant.id,
      'emergency',
      rows.map((r) => r.id),
    );
    const facts = rows.map((row) => ({
      id: row.id,
      noActionReason: row.noActionReason,
      liveActions: actions.filter((a) => a.recordId === row.id && !a.voided).length,
    }));
    return {
      facts,
      items: rows.map((row, index) => ({
        id: row.id,
        seq: row.seq,
        text: row.text,
        noActionReason: row.noActionReason,
        answered: improvementAnswered(facts[index] as ImprovementFacts),
        actions: actions
          .filter((a) => a.recordId === row.id)
          .map((a) => ({
            id: a.id,
            reference: `${project.code}-ACT-${String(a.number).padStart(4, '0')}`,
            status: a.status,
            voided: a.voided,
            href: `/projects/${project.id}/actions/${a.id}`,
          })),
      })),
    };
  }

  private event(owner: OwnerRecord, name: string): EmergencyEvent {
    return `emergency_${owner.kind}.${name}` as EmergencyEvent;
  }

  private snapshot(owner: OwnerRecord) {
    return owner.kind === 'drill'
      ? { drillReference: owner.reference }
      : { responseReference: owner.reference };
  }

  async addImprovement(scope: EmergencyScope, owner: OwnerRecord, input: Text): Promise<void> {
    const rows = await this.rows(owner.id);
    if (rows.length >= EMERGENCY_LIMITS.improvementsMax) throw new EmergencyImprovementLimitError();
    const now = this.ctx.now();
    const by = scope.principal.userId;
    const seq = (rows.at(-1)?.seq ?? 0) + 1;
    try {
      await this.ctx.commit(
        this.ctx.db.insert(emergencyImprovement).values({
          id: generateId(),
          companyId: scope.tenant.id,
          projectId: scope.project.id,
          ownerKind: owner.kind,
          ownerId: owner.id,
          seq,
          text: input.text,
          noActionReason: null,
          createdAt: now,
          createdBy: by,
          updatedAt: now,
          updatedBy: by,
        }),
        owner.touch,
        ...this.ctx.record(scope, entityOf(owner), this.event(owner, 'improvement_added'), {
          newValue: { seq, text: input.text },
          snapshot: this.snapshot(owner),
        }),
      );
    } catch (error) {
      if (String(error).includes('UNIQUE'))
        throw new ConflictError('Someone else added an improvement. Try again.');
      throw error;
    }
  }

  private async find(owner: OwnerRecord, id: string): Promise<EmergencyImprovementRow> {
    const row = (await this.rows(owner.id)).find((r) => r.id === id);
    if (!row) throw new NotFoundError();
    return row;
  }

  async updateImprovement(
    scope: EmergencyScope,
    owner: OwnerRecord,
    id: string,
    input: Update,
  ): Promise<void> {
    const row = await this.find(owner, id);
    if (input.noActionReason) {
      const { facts } = await this.improvements(scope, owner.id);
      if ((facts.find((f) => f.id === id)?.liveActions ?? 0) > 0)
        throw new ConflictError('This improvement already has an action.');
    }
    const values = {
      text: input.text ?? row.text,
      noActionReason: input.noActionReason === undefined ? row.noActionReason : input.noActionReason,
    };
    await this.ctx.commit(
      this.ctx.db
        .update(emergencyImprovement)
        .set({ ...values, updatedAt: this.ctx.now(), updatedBy: scope.principal.userId })
        .where(eq(emergencyImprovement.id, id)),
      owner.touch,
      ...this.ctx.record(scope, entityOf(owner), this.event(owner, 'improvement_answered'), {
        oldValue: { text: row.text, noActionReason: row.noActionReason },
        newValue: { seq: row.seq, ...values },
        snapshot: this.snapshot(owner),
      }),
    );
  }

  /** An improvement with an action stays: the action links back to it. */
  async removeImprovement(scope: EmergencyScope, owner: OwnerRecord, id: string): Promise<void> {
    const row = await this.find(owner, id);
    const { items } = await this.improvements(scope, owner.id);
    if (items.find((i) => i.id === id)?.actions.length)
      throw new ConflictError('An improvement with an action can’t be removed.');
    await this.ctx.commit(
      this.ctx.db.delete(emergencyImprovement).where(eq(emergencyImprovement.id, id)),
      owner.touch,
      ...this.ctx.record(scope, entityOf(owner), this.event(owner, 'improvement_removed'), {
        oldValue: { seq: row.seq, text: row.text },
        snapshot: this.snapshot(owner),
      }),
    );
  }

  async raiseAction(
    scope: EmergencyScope,
    owner: OwnerRecord,
    id: string,
    input: ActionInput,
  ): Promise<void> {
    if (!scope.granted.has('projects.actions.create')) throw new ForbiddenError();
    const row = await this.find(owner, id);
    const { tenant, project, principal } = scope;
    const engine = new ActionEngine(new ActionContext(this.ctx.deps));
    await withActionNumber(async () => {
      const prepared = await engine.prepare({
        tenant,
        project: { id: project.id, code: project.code, status: project.status as never },
        source: {
          module: 'emergency',
          recordId: row.id,
          label: improvementLabel(owner.reference, row.seq),
          topic: null,
        },
        type: 'corrective',
        priority: input.priority,
        title: input.title,
        description: input.description ?? null,
        ownerId: input.ownerId,
        dueOn: input.dueOn,
        place: owner.place,
        createdBy: principal.userId,
      });
      await this.ctx.commit(
        ...prepared.statements,
        // It is one or the other: an action takes the "no action needed" back.
        this.ctx.db
          .update(emergencyImprovement)
          .set({ noActionReason: null, updatedAt: this.ctx.now(), updatedBy: principal.userId })
          .where(eq(emergencyImprovement.id, row.id)),
        owner.touch,
        ...this.ctx.record(scope, entityOf(owner), this.event(owner, 'action_raised'), {
          newValue: { seq: row.seq, action: prepared.reference },
          snapshot: { ...this.snapshot(owner), actionReference: prepared.reference },
        }),
      );
    });
  }

  // ---- Files (O-303) -----------------------------------------------------------------------

  fileRows(ownerId: string): Promise<EmergencyFileRow[]> {
    return this.ctx.db
      .select()
      .from(emergencyFile)
      .where(and(eq(emergencyFile.ownerId, ownerId), isNull(emergencyFile.removedAt)))
      .orderBy(asc(emergencyFile.createdAt), asc(emergencyFile.id))
      .all();
  }

  async files(companyId: string, ownerId: string): Promise<EmergencyFileDto[]> {
    const rows = await this.fileRows(ownerId);
    const stored = await Promise.all(rows.map((row) => this.ctx.files.find(row.fileId, companyId)));
    return rows.flatMap((row, index) => {
      const found = stored[index];
      return found
        ? [
            {
              id: row.id,
              name: found.fileName,
              contentType: found.contentType,
              size: found.sizeBytes,
            },
          ]
        : [];
    });
  }

  linkFile(companyId: string, kind: EmergencyOwner, ownerId: string, fileId: string, by: string) {
    return this.ctx.db.insert(emergencyFile).values({
      id: generateId(),
      companyId,
      ownerKind: kind,
      ownerId,
      fileId,
      removedAt: null,
      removedBy: null,
      createdAt: this.ctx.now(),
      createdBy: by,
    });
  }

  async addFile(
    scope: EmergencyScope,
    owner: { kind: EmergencyOwner; id: string; touch: Statement[] },
    file: File,
  ): Promise<void> {
    const limit =
      owner.kind === 'plan' ? EMERGENCY_LIMITS.planFilesMax : EMERGENCY_LIMITS.recordFilesMax;
    if ((await this.fileRows(owner.id)).length >= limit) throw new EmergencyFileLimitError(limit);
    const by = scope.principal.userId;
    const stored = await this.ctx.files.store({
      companyId: scope.tenant.id,
      category: 'emergency_file',
      uploadedBy: by,
      file,
      beforeWrite: this.ctx.storageCheck(scope.tenant.id),
    });
    await this.ctx.commit(
      ...owner.touch,
      stored.statement,
      this.linkFile(scope.tenant.id, owner.kind, owner.id, stored.row.id, by),
      ...this.ctx.record(
        scope,
        entityOf(owner),
        `emergency_${owner.kind}.file_added` as EmergencyEvent,
        {
          newValue: { type: stored.row.contentType, size: stored.row.sizeBytes },
          snapshot: { fileName: stored.row.fileName },
        },
      ),
    );
  }

  async removeFile(
    scope: EmergencyScope,
    owner: { kind: EmergencyOwner; id: string; touch: Statement[] },
    id: string,
  ): Promise<void> {
    const row = (await this.fileRows(owner.id)).find((f) => f.id === id);
    if (!row) throw new NotFoundError();
    await this.ctx.commit(
      ...owner.touch,
      this.ctx.db
        .update(emergencyFile)
        .set({ removedAt: this.ctx.now(), removedBy: scope.principal.userId })
        .where(eq(emergencyFile.id, id)),
      ...this.ctx.record(
        scope,
        entityOf(owner),
        `emergency_${owner.kind}.file_removed` as EmergencyEvent,
        { oldValue: { fileId: row.fileId } },
      ),
    );
  }

  async open(companyId: string, ownerId: string, id: string): Promise<OpenedFile | null> {
    const row = (await this.fileRows(ownerId)).find((f) => f.id === id);
    return row ? this.ctx.files.open(row.fileId, companyId) : null;
  }
}
