import {
  addIsoDays,
  EQUIPMENT_LIMITS,
  equipmentCertificateRequestSchema,
  equipmentMaintenanceRequestSchema,
  equipmentNextDue,
  type EquipmentScheduleRequest,
  generateId,
  type UpdateEquipmentScheduleRequest,
} from '@hse/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import { type EquipmentContext, type EquipmentScope, errorText } from './equipment-context';
import {
  EquipmentCertificateClosedError,
  EquipmentInUseError,
  EquipmentLimitError,
  EquipmentRecordVoidedError,
  EquipmentScheduleExistsError,
  EquipmentTemplateRetiredError,
} from './equipment.errors';
import {
  equipmentCertificate,
  type EquipmentCertificateRow,
  equipmentHold,
  equipmentMaintenance,
  type EquipmentMaintenanceRow,
  equipmentSchedule,
  type EquipmentScheduleRow,
} from './equipment.schema';

type CertificateInput = z.output<typeof equipmentCertificateRequestSchema>;
type MaintenanceInput = z.output<typeof equipmentMaintenanceRequestSchema>;

const L = EQUIPMENT_LIMITS;

/** US-097 – US-099: schedules, certificates and maintenance records of one loaded item. */
export class EquipmentRecordsService {
  constructor(private readonly ctx: EquipmentContext) {}

  private get db() {
    return this.ctx.db;
  }

  // ---- Schedules (US-097, T-133) ---------------------------------------------------------

  /** Checked rows for new schedules; `skipRetired` leaves out templates that can't be used. */
  async newSchedules(
    tenant: Pick<TenantCompany, 'id' | 'timeZone'>,
    principal: Principal,
    equipmentId: string,
    inputs: readonly EquipmentScheduleRequest[],
    skipRetired: boolean,
  ): Promise<EquipmentScheduleRow[]> {
    const today = this.ctx.today(tenant);
    const now = this.ctx.now();
    const templates = await this.ctx.inspections.templates(tenant.id);
    const rows: EquipmentScheduleRow[] = [];
    for (const [index, input] of inputs.entries()) {
      const template = templates.get(input.templateId);
      if (!template || template.retired) {
        if (skipRetired) continue;
        if (template) throw new EquipmentTemplateRetiredError();
        throw new ValidationError([
          { path: `schedules.${String(index)}.templateId`, message: 'unknown' },
        ]);
      }
      if (rows.some((r) => r.templateId === input.templateId))
        throw new EquipmentScheduleExistsError();
      if (
        input.firstDueOn < today ||
        input.firstDueOn > equipmentNextDue(today, input.unit, input.count)
      )
        throw new ValidationError([{ path: 'firstDueOn', message: 'invalidDate' }]);
      rows.push({
        id: generateId(),
        companyId: tenant.id,
        equipmentId,
        templateId: input.templateId,
        intervalUnit: input.unit,
        intervalCount: input.count,
        noticeDays: input.noticeDays,
        firstDueOn: input.firstDueOn,
        lastDoneOn: null,
        lastInspectionId: null,
        nextDueOn: input.firstDueOn,
        active: true,
        stoppedAt: null,
        stoppedBy: null,
        version: 1,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      });
    }
    return rows;
  }

  private async schedule(scope: EquipmentScope, id: string): Promise<EquipmentScheduleRow> {
    const row = await this.db
      .select()
      .from(equipmentSchedule)
      .where(
        and(
          eq(equipmentSchedule.equipmentId, scope.item.id),
          eq(equipmentSchedule.id, id),
          eq(equipmentSchedule.active, true),
        ),
      )
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  private async templateNames(companyId: string, id: string) {
    const template = (await this.ctx.inspections.templates(companyId)).get(id);
    return {
      templateNameEn: template?.nameEn ?? null,
      templateNameAr: template?.nameAr ?? null,
    };
  }

  async addSchedule(scope: EquipmentScope, input: EquipmentScheduleRequest): Promise<void> {
    const existing = await this.db
      .select({ templateId: equipmentSchedule.templateId })
      .from(equipmentSchedule)
      .where(
        and(eq(equipmentSchedule.equipmentId, scope.item.id), eq(equipmentSchedule.active, true)),
      )
      .all();
    if (existing.some((s) => s.templateId === input.templateId))
      throw new EquipmentScheduleExistsError();
    if (existing.length >= L.schedulesMax) throw new EquipmentLimitError(L.schedulesMax);
    const [row] = await this.newSchedules(
      scope.tenant,
      scope.principal,
      scope.item.id,
      [input],
      false,
    );
    if (!row) throw new NotFoundError();
    try {
      await this.ctx.commit(
        this.db.insert(equipmentSchedule).values(row),
        ...this.ctx.record(this.ctx.of(scope), 'equipment.schedule_added', {
          newValue: {
            templateId: row.templateId,
            unit: row.intervalUnit,
            count: row.intervalCount,
            firstDueOn: row.firstDueOn,
          },
          snapshot: {
            ...(await this.templateNames(scope.tenant.id, row.templateId)),
            date: row.firstDueOn,
          },
        }),
      );
    } catch (error) {
      if (errorText(error).includes('UNIQUE')) throw new EquipmentScheduleExistsError();
      throw error;
    }
  }

  private scheduleUpdate(
    row: EquipmentScheduleRow,
    by: string,
    values: Partial<EquipmentScheduleRow>,
  ) {
    return [
      this.db
        .select({
          ok: sql<number>`case when ${equipmentSchedule.version} = ${row.version} then 1 else json('schedule changed') end`,
        })
        .from(equipmentSchedule)
        .where(eq(equipmentSchedule.id, row.id)),
      this.db
        .update(equipmentSchedule)
        .set({
          ...values,
          version: row.version + 1,
          updatedAt: this.ctx.now(),
          updatedBy: by,
        })
        .where(eq(equipmentSchedule.id, row.id)),
    ];
  }

  /** A new interval counts from the day it was last done, or keeps the first due date. */
  async changeSchedule(
    scope: EquipmentScope,
    id: string,
    input: UpdateEquipmentScheduleRequest,
  ): Promise<void> {
    const row = await this.schedule(scope, id);
    if (row.version !== input.version)
      throw new ConflictError(
        'Someone else changed this schedule. Reload to see the latest version.',
      );
    const nextDueOn = row.lastDoneOn
      ? equipmentNextDue(row.lastDoneOn, input.unit, input.count)
      : row.nextDueOn;
    const values = {
      intervalUnit: input.unit,
      intervalCount: input.count,
      noticeDays: input.noticeDays,
      nextDueOn,
    };
    const before = {
      intervalUnit: row.intervalUnit,
      intervalCount: row.intervalCount,
      noticeDays: row.noticeDays,
      nextDueOn: row.nextDueOn,
    };
    await this.ctx.commit(
      ...this.scheduleUpdate(row, scope.principal.userId, values),
      ...this.ctx.record(this.ctx.of(scope), 'equipment.schedule_changed', {
        oldValue: before,
        newValue: values,
        changes: { before, after: values },
        snapshot: {
          ...(await this.templateNames(scope.tenant.id, row.templateId)),
          date: nextDueOn,
        },
      }),
    );
  }

  async stopSchedule(scope: EquipmentScope, id: string): Promise<void> {
    const row = await this.schedule(scope, id);
    await this.ctx.commit(
      ...this.scheduleUpdate(row, scope.principal.userId, {
        active: false,
        stoppedAt: this.ctx.now(),
        stoppedBy: scope.principal.userId,
      }),
      ...this.ctx.record(this.ctx.of(scope), 'equipment.schedule_stopped', {
        oldValue: { templateId: row.templateId, nextDueOn: row.nextDueOn },
        snapshot: await this.templateNames(scope.tenant.id, row.templateId),
      }),
    );
  }

  // ---- Certificates (US-099, T-134) ------------------------------------------------------

  async certificate(scope: EquipmentScope, id: string): Promise<EquipmentCertificateRow> {
    const row = await this.db
      .select()
      .from(equipmentCertificate)
      .where(
        and(eq(equipmentCertificate.equipmentId, scope.item.id), eq(equipmentCertificate.id, id)),
      )
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  async openCertificate(scope: EquipmentScope, id: string): Promise<EquipmentCertificateRow> {
    const row = await this.certificate(scope, id);
    if (row.voidedAt || row.replacedAt) throw new EquipmentCertificateClosedError();
    return row;
  }

  /** `replaces`: a renewal. The old row closes in the same batch, so only one renewal succeeds. */
  async addCertificate(
    scope: EquipmentScope,
    input: CertificateInput,
    replacesId: string | null = null,
  ): Promise<string> {
    if (input.issuedOn > this.ctx.today(scope.tenant))
      throw new ValidationError([{ path: 'issuedOn', message: 'future' }]);
    const old = replacesId ? await this.openCertificate(scope, replacesId) : null;
    if (!old) {
      const count = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(equipmentCertificate)
        .where(
          and(
            eq(equipmentCertificate.equipmentId, scope.item.id),
            isNull(equipmentCertificate.voidedAt),
            isNull(equipmentCertificate.replacedAt),
          ),
        )
        .get();
      if ((count?.n ?? 0) >= L.certificatesMax) throw new EquipmentLimitError(L.certificatesMax);
    }
    const now = this.ctx.now();
    const by = scope.principal.userId;
    const id = generateId();
    const values = {
      type: input.type,
      typeName: input.type === 'other' ? (input.typeName ?? null) : null,
      number: input.number ?? null,
      issuer: input.issuer,
      issuedOn: input.issuedOn,
      expiresOn: input.expiresOn ?? null,
    };
    await this.ctx.commit(
      ...(old
        ? [
            // The trigger refuses this when someone else has just renewed or voided it.
            this.db
              .update(equipmentCertificate)
              .set({ replacedAt: now, updatedAt: now, updatedBy: by })
              .where(eq(equipmentCertificate.id, old.id)),
          ]
        : []),
      this.db.insert(equipmentCertificate).values({
        id,
        companyId: scope.tenant.id,
        equipmentId: scope.item.id,
        ...values,
        replacesId: old?.id ?? null,
        replacedAt: null,
        voidedAt: null,
        voidedBy: null,
        voidReason: null,
        createdAt: now,
        createdBy: by,
        updatedAt: now,
        updatedBy: by,
      }),
      ...this.ctx.record(
        this.ctx.of(scope),
        old ? 'equipment.certificate_renewed' : 'equipment.certificate_added',
        {
          oldValue: old ? { id: old.id, expiresOn: old.expiresOn } : null,
          newValue: { id, ...values },
          snapshot: {
            certificateType: values.typeName ?? values.type,
            date: values.expiresOn,
          },
        },
      ),
    );
    return id;
  }

  async voidCertificate(scope: EquipmentScope, id: string, reason: string): Promise<void> {
    const row = await this.openCertificate(scope, id);
    const now = this.ctx.now();
    const by = scope.principal.userId;
    await this.ctx.commit(
      this.db
        .update(equipmentCertificate)
        .set({
          voidedAt: now,
          voidedBy: by,
          voidReason: reason,
          updatedAt: now,
          updatedBy: by,
        })
        .where(eq(equipmentCertificate.id, id)),
      ...this.ctx.record(this.ctx.of(scope), 'equipment.certificate_voided', {
        newValue: { id, reason },
        snapshot: {
          certificateType: row.typeName ?? row.type,
          reason: reason.slice(0, 200),
        },
      }),
    );
  }

  // ---- Maintenance (US-098, O-277) -------------------------------------------------------

  async addMaintenance(scope: EquipmentScope, input: MaintenanceInput): Promise<string> {
    const today = this.ctx.today(scope.tenant);
    if (input.doneOn > today || input.doneOn < addIsoDays(today, -L.maintenanceBackDays))
      throw new ValidationError([{ path: 'doneOn', message: 'invalidDate' }]);
    const id = generateId();
    await this.ctx.commit(
      this.db.insert(equipmentMaintenance).values({
        id,
        companyId: scope.tenant.id,
        equipmentId: scope.item.id,
        projectId: scope.project?.id ?? null,
        kind: input.kind,
        doneOn: input.doneOn,
        description: input.description,
        doneBy: input.doneBy,
        reference: input.reference ?? null,
        voidedAt: null,
        voidedBy: null,
        voidReason: null,
        createdAt: this.ctx.now(),
        createdBy: scope.principal.userId,
      }),
      ...this.ctx.record(this.ctx.of(scope), 'equipment.maintenance_added', {
        newValue: { id, kind: input.kind, doneOn: input.doneOn },
        snapshot: { maintenanceKind: input.kind, date: input.doneOn },
      }),
    );
    return id;
  }

  async maintenance(scope: EquipmentScope, id: string): Promise<EquipmentMaintenanceRow> {
    const row = await this.db
      .select()
      .from(equipmentMaintenance)
      .where(
        and(eq(equipmentMaintenance.equipmentId, scope.item.id), eq(equipmentMaintenance.id, id)),
      )
      .get();
    if (!row) throw new NotFoundError();
    if (row.voidedAt) throw new EquipmentRecordVoidedError();
    return row;
  }

  async voidMaintenance(scope: EquipmentScope, id: string, reason: string): Promise<void> {
    const row = await this.maintenance(scope, id);
    const used = and(
      eq(equipmentHold.evidenceKind, 'maintenance'),
      eq(equipmentHold.evidenceId, id),
    );
    if (
      await this.db.select({ id: equipmentHold.id }).from(equipmentHold).where(used).limit(1).get()
    )
      throw new EquipmentInUseError('evidence');
    await this.ctx.commit(
      // Checked again inside the batch: a release may use it at this moment.
      this.db
        .select({
          ok: sql<number>`case when count(*) = 0 then 1 else json('record used') end`,
        })
        .from(equipmentHold)
        .where(used),
      this.db
        .update(equipmentMaintenance)
        .set({
          voidedAt: this.ctx.now(),
          voidedBy: scope.principal.userId,
          voidReason: reason,
        })
        .where(eq(equipmentMaintenance.id, id)),
      ...this.ctx.record(this.ctx.of(scope), 'equipment.maintenance_voided', {
        newValue: { id, reason },
        snapshot: {
          maintenanceKind: row.kind,
          date: row.doneOn,
          reason: reason.slice(0, 200),
        },
      }),
    );
  }
}
