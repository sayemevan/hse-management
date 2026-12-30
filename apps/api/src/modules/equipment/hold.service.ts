import {
  EQUIPMENT_LIMITS,
  EQUIPMENT_SUBJECT,
  type EquipmentEvidenceDto,
  equipmentHoldActionRequestSchema,
  generateId,
  inspectionReference,
  type ProjectStatus,
  releaseHoldRequestSchema,
  zonedIsoDate,
} from '@hse/shared';
import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';

import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/app-error';
import type { Statement } from '../../database/unit-of-work';
import { ActionContext, ActionEngine, withActionNumber } from '../action';
import type { SubjectInspection } from '../inspection';
import { type EquipmentContext, equipmentLabel, type EquipmentScope } from './equipment-context';
import {
  EquipmentEvidenceRequiredError,
  EquipmentHoldClosedError,
  EquipmentSelfReleaseError,
} from './equipment.errors';
import {
  equipmentHold,
  type EquipmentHoldRow,
  equipmentMaintenance,
  type EquipmentMaintenanceRow,
} from './equipment.schema';

type ReleaseInput = z.output<typeof releaseHoldRequestSchema>;
type ActionInput = z.output<typeof equipmentHoldActionRequestSchema>;

interface Candidates {
  inspections: SubjectInspection[];
  maintenance: EquipmentMaintenanceRow[];
  mistake: boolean;
  /** The failed inspection of a `failed_inspection` hold. */
  failed: SubjectInspection | null;
  anyTemplate: boolean;
}

/** US-100 (T-132, O-276): why equipment must not be used, and how it comes back. */
export class EquipmentHoldService {
  constructor(private readonly ctx: EquipmentContext) {}

  private get db() {
    return this.ctx.db;
  }

  async hold(scope: EquipmentScope, id: string): Promise<EquipmentHoldRow> {
    const row = await this.db
      .select()
      .from(equipmentHold)
      .where(and(eq(equipmentHold.equipmentId, scope.item.id), eq(equipmentHold.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  async openHold(scope: EquipmentScope, id: string): Promise<EquipmentHoldRow> {
    const row = await this.hold(scope, id);
    if (row.closedAt) throw new EquipmentHoldClosedError();
    return row;
  }

  /** Anyone with `.report`, also when the item is already unavailable. */
  async report(scope: EquipmentScope, description: string): Promise<string> {
    const id = generateId();
    await this.ctx.commit(
      this.db.insert(equipmentHold).values({
        id,
        companyId: scope.tenant.id,
        equipmentId: scope.item.id,
        projectId: scope.project?.id ?? null,
        kind: 'reported_unsafe',
        inspectionId: null,
        description,
        openedAt: this.ctx.now(),
        openedBy: scope.principal.userId,
        version: 1,
      }),
      ...this.ctx.record(this.ctx.of(scope), 'equipment.hold_opened', {
        newValue: { holdId: id, kind: 'reported_unsafe', description },
        snapshot: {
          holdKind: 'reported_unsafe',
          reason: description.slice(0, 200),
        },
      }),
      ...(await this.ctx.notifyHolders(
        scope.tenant,
        scope.item,
        'equipment.unavailable',
        scope.principal.userId,
        {
          reason: description.slice(0, 120),
        },
      )),
    );
    return id;
  }

  // ---- Evidence (O-276) ------------------------------------------------------------------

  /** Everything that could return the item to service, whoever made it. */
  private async candidates(scope: EquipmentScope, hold: EquipmentHoldRow): Promise<Candidates> {
    const all = await this.ctx.inspections.forSubject(
      scope.tenant.id,
      EQUIPMENT_SUBJECT,
      scope.item.id,
    );
    const safe = all.filter(
      (i) =>
        !i.cancelled &&
        (i.status === 'approved' || i.status === 'closed') &&
        i.verdict !== null &&
        i.verdict !== 'unsafe' &&
        i.startedAt !== null,
    );
    if (hold.kind === 'failed_inspection') {
      const failed = all.find((i) => i.id === hold.inspectionId) ?? null;
      const template = failed
        ? (await this.ctx.inspections.templates(scope.tenant.id)).get(failed.templateId)
        : undefined;
      const anyTemplate = template?.retired ?? true;
      const after = failed?.startedAt ?? hold.openedAt.getTime();
      return {
        inspections: safe.filter(
          (i) => (i.startedAt ?? 0) > after && (anyTemplate || i.templateId === failed?.templateId),
        ),
        maintenance: [],
        mistake: false,
        failed,
        anyTemplate,
      };
    }
    const reportedOn = zonedIsoDate(hold.openedAt.getTime(), scope.tenant.timeZone);
    return {
      inspections: safe.filter((i) => (i.startedAt ?? 0) > hold.openedAt.getTime()),
      maintenance: await this.db
        .select()
        .from(equipmentMaintenance)
        .where(
          and(
            eq(equipmentMaintenance.equipmentId, scope.item.id),
            isNull(equipmentMaintenance.voidedAt),
            gte(equipmentMaintenance.doneOn, reportedOn),
          ),
        )
        .orderBy(desc(equipmentMaintenance.doneOn))
        .all(),
      mistake: true,
      failed: null,
      anyTemplate: true,
    };
  }

  async evidence(scope: EquipmentScope, id: string): Promise<EquipmentEvidenceDto> {
    if (!scope.access.release) throw new ForbiddenError();
    const hold = await this.openHold(scope, id);
    const found = await this.candidates(scope, hold);
    const me = scope.principal.userId;
    const projects = await this.ctx.projects.getMany(scope.tenant.id, [
      ...new Set(found.inspections.map((i) => i.projectId)),
    ]);
    const inspections: EquipmentEvidenceDto['inspections'] = [];
    for (const row of found.inspections) {
      // O-282: evidence from a project the reader can't open is offered without its number.
      const readable = await this.ctx.inspections.canView(scope.principal, scope.tenant.id, row);
      inspections.push({
        id: row.id,
        reference: readable
          ? inspectionReference(projects.get(row.projectId)?.code ?? '', row.number)
          : null,
        date: row.inspectedOn,
        templateNameEn: row.templateNameEn,
        templateNameAr: row.templateNameAr,
        own: row.inspectorId === me,
      });
    }
    const { failed } = found;
    return {
      inspections,
      maintenance: found.maintenance.map((m) => ({
        id: m.id,
        doneOn: m.doneOn,
        description: m.description,
        own: m.createdBy === me,
      })),
      mistake: found.mistake && hold.openedBy !== me,
      needsTemplate: failed
        ? {
            id: failed.templateId,
            nameEn: failed.templateNameEn,
            nameAr: failed.templateNameAr,
            anyTemplate: found.anyTemplate,
          }
        : null,
      openFindings: failed ? await this.ctx.inspections.openFindings(failed.id) : 0,
    };
  }

  /** Two people (O-276): whoever made the evidence can't also release. */
  async release(scope: EquipmentScope, id: string, input: ReleaseInput): Promise<void> {
    const hold = await this.openHold(scope, id);
    if (hold.version !== input.version)
      throw new ConflictError('Someone else changed this. Reload to see the latest version.');
    const me = scope.principal.userId;
    const found = await this.candidates(scope, hold);
    const { evidence } = input;
    const guards: Statement[] = [];
    let author: string | undefined;
    if (evidence.kind === 'inspection') {
      author = found.inspections.find((i) => i.id === evidence.id)?.inspectorId;
    } else if (evidence.kind === 'maintenance') {
      author = found.maintenance.find((m) => m.id === evidence.id)?.createdBy;
      guards.push(
        this.db
          .select({
            ok: sql<number>`case when ${equipmentMaintenance.voidedAt} is null then 1 else json('evidence voided') end`,
          })
          .from(equipmentMaintenance)
          .where(eq(equipmentMaintenance.id, evidence.id)),
      );
    } else if (found.mistake) {
      author = hold.openedBy;
    }
    if (!author)
      throw new EquipmentEvidenceRequiredError(
        hold.kind === 'failed_inspection' ? 'inspection' : 'inspection_or_maintenance',
      );
    if (author === me) throw new EquipmentSelfReleaseError();

    const last = (await this.ctx.openHoldCount(scope.item.id)) <= 1;
    const evidenceId = evidence.kind === 'mistake' ? null : evidence.id;
    await this.ctx.commit(
      ...guards,
      // The `equipment_hold_closed` trigger refuses a second release.
      this.db
        .update(equipmentHold)
        .set({
          closedAt: this.ctx.now(),
          closedBy: me,
          closeKind: 'released',
          closeNote: input.note,
          evidenceKind: evidence.kind,
          evidenceId,
          version: hold.version + 1,
        })
        .where(eq(equipmentHold.id, id)),
      ...this.ctx.record(this.ctx.of(scope), 'equipment.hold_released', {
        newValue: {
          holdId: id,
          evidenceKind: evidence.kind,
          evidenceId,
          note: input.note,
        },
        snapshot: { holdKind: hold.kind, reason: input.note.slice(0, 200) },
      }),
      ...(last
        ? await this.ctx.notifyHolders(
            scope.tenant,
            scope.item,
            'equipment.released',
            me,
            {},
            hold.kind === 'reported_unsafe' ? [hold.openedBy] : [],
          )
        : []),
    );
  }

  // ---- Actions (T-57) --------------------------------------------------------------------

  async raiseAction(scope: EquipmentScope, id: string, input: ActionInput): Promise<void> {
    const { project, tenant, principal, item } = scope;
    const hold = await this.openHold(scope, id);
    const { bucket } = this.ctx.deps;
    if (!project || !bucket) throw new NotFoundError();
    if (!scope.granted.has('projects.actions.create')) throw new ForbiddenError();
    const engine = new ActionEngine(new ActionContext({ ...this.ctx.deps, bucket }));
    const assignment = scope.current.find((a) => a.projectId === project.id);
    await withActionNumber(async () => {
      const prepared = await engine.prepare({
        tenant,
        project: {
          id: project.id,
          code: project.code,
          status: project.status as ProjectStatus,
        },
        source: {
          module: EQUIPMENT_SUBJECT,
          recordId: hold.id,
          label: `${equipmentLabel(item)} · ${hold.kind === 'reported_unsafe' ? 'Reported unsafe' : 'Failed inspection'}`,
        },
        type: 'corrective',
        priority: input.priority,
        title: input.title,
        description: input.description ?? null,
        ownerId: input.ownerId,
        dueOn: input.dueOn,
        place: {
          areaId: assignment?.areaId ?? null,
          locationId: assignment?.locationId ?? null,
          workZoneId: assignment?.workZoneId ?? null,
        },
        createdBy: principal.userId,
      });
      await this.ctx.commit(
        ...prepared.statements,
        ...this.ctx.record(this.ctx.of(scope), 'equipment.hold_action_raised', {
          newValue: { holdId: id, action: prepared.reference },
          snapshot: { actionReference: prepared.reference },
        }),
      );
    });
  }
}

export const HOLD_FILES_MAX = EQUIPMENT_LIMITS.filesMax;
