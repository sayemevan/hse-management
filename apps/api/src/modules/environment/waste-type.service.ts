import {
  generateId,
  normalizeSearchText,
  WASTE_LIMITS,
  WASTE_TYPE_SEEDS,
  type WasteTypeDto,
  type wasteTypeRequestSchema,
} from '@hse/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, NotFoundError } from '../../core/errors/app-error';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import type { AuditAction } from '../../platform/audit-log';
import { type EnvironmentContext, errorText } from './environment-context';
import { WasteTypeInUseError, WasteTypeLimitError } from './environment.errors';
import { wasteRecord, wasteType, type WasteTypeRow } from './environment.schema';

type TypeInput = z.output<typeof wasteTypeRequestSchema>;

const key = (value: string | null | undefined) => (value ? normalizeSearchText(value) : null);

/** US-103 (O-292): the company's waste types. */
export class WasteTypeService {
  constructor(private readonly ctx: EnvironmentContext) {}

  private rows(companyId: string): Promise<WasteTypeRow[]> {
    return this.ctx.db
      .select()
      .from(wasteType)
      .where(eq(wasteType.companyId, companyId))
      .orderBy(asc(wasteType.position))
      .all();
  }

  private async ensureSeeded(companyId: string): Promise<WasteTypeRow[]> {
    const existing = await this.rows(companyId);
    if (existing.length > 0) return existing;
    const now = this.ctx.now();
    await new UnitOfWork(this.ctx.db)
      .add(
        ...WASTE_TYPE_SEEDS.map((seed, index) =>
          this.ctx.db
            .insert(wasteType)
            .values({
              id: generateId(),
              companyId,
              nameEn: seed.nameEn,
              nameAr: seed.nameAr,
              nameKeyEn: key(seed.nameEn),
              nameKeyAr: key(seed.nameAr),
              hazardous: seed.hazardous,
              unit: seed.unit,
              status: 'active',
              position: index + 1,
              seedKey: seed.seedKey,
              createdAt: now,
              createdBy: null,
              updatedAt: now,
              updatedBy: null,
            })
            .onConflictDoNothing(),
        ),
      )
      .commit();
    return this.rows(companyId);
  }

  async list(companyId: string): Promise<WasteTypeDto[]> {
    const rows = await this.ensureSeeded(companyId);
    const used = new Set(
      (
        await this.ctx.db
          .selectDistinct({ id: wasteRecord.typeId })
          .from(wasteRecord)
          .where(eq(wasteRecord.companyId, companyId))
          .all()
      ).map((row) => row.id),
    );
    return rows.map((row) => ({
      id: row.id,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      hazardous: row.hazardous,
      unit: row.unit,
      status: row.status,
      position: row.position,
      inUse: used.has(row.id),
    }));
  }

  async find(companyId: string, id: string): Promise<WasteTypeRow | undefined> {
    return this.ctx.db
      .select()
      .from(wasteType)
      .where(and(eq(wasteType.companyId, companyId), eq(wasteType.id, id)))
      .get();
  }

  private async dto(companyId: string, id: string): Promise<WasteTypeDto> {
    const found = (await this.list(companyId)).find((type) => type.id === id);
    if (!found) throw new NotFoundError();
    return found;
  }

  private audit(
    companyId: string,
    principal: Principal,
    action: AuditAction,
    id: string,
    oldValue: Record<string, unknown> | null,
    newValue: Record<string, unknown> | null,
  ): Statement {
    return this.ctx.audit.entry({
      action,
      actorUserId: principal.userId,
      companyId,
      entityType: 'waste_type',
      entityId: id,
      oldValue,
      newValue,
    });
  }

  private values(input: TypeInput) {
    return {
      nameEn: input.nameEn ?? null,
      nameAr: input.nameAr ?? null,
      nameKeyEn: key(input.nameEn),
      nameKeyAr: key(input.nameAr),
      hazardous: input.hazardous,
      unit: input.unit,
    };
  }

  private async commitNamed(...statements: Statement[]): Promise<void> {
    try {
      await new UnitOfWork(this.ctx.db).add(...statements).commit();
    } catch (error) {
      if (errorText(error).includes('UNIQUE')) throw new ConflictError('This name is already used.');
      throw error;
    }
  }

  /** The other rows that move when one type goes to `position`. */
  private reorder(rows: readonly WasteTypeRow[], id: string, position: number): Statement[] {
    const order = rows.filter((row) => row.id !== id).map((row) => row.id);
    order.splice(Math.min(position, order.length + 1) - 1, 0, id);
    return order.flatMap((rowId, index) =>
      rows.find((row) => row.id === rowId)?.position === index + 1
        ? []
        : [
            this.ctx.db
              .update(wasteType)
              .set({ position: index + 1 })
              .where(eq(wasteType.id, rowId)),
          ],
    );
  }

  async create(tenant: TenantCompany, principal: Principal, input: TypeInput): Promise<WasteTypeDto> {
    const rows = await this.ensureSeeded(tenant.id);
    if (rows.length >= WASTE_LIMITS.typesMax) throw new WasteTypeLimitError();
    const now = this.ctx.now();
    const id = generateId();
    const values = this.values(input);
    await this.commitNamed(
      this.ctx.db.insert(wasteType).values({
        id,
        companyId: tenant.id,
        ...values,
        status: 'active',
        position: (rows.at(-1)?.position ?? 0) + 1,
        seedKey: null,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      }),
      ...(input.position ? this.reorder(rows, id, input.position) : []),
      this.audit(tenant.id, principal, 'waste_type.created', id, null, input),
    );
    return this.dto(tenant.id, id);
  }

  async update(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: TypeInput,
  ): Promise<WasteTypeDto> {
    const rows = await this.rows(tenant.id);
    const row = rows.find((r) => r.id === id);
    if (!row) throw new NotFoundError();
    if (input.hazardous !== row.hazardous && (await this.dto(tenant.id, id)).inUse)
      throw new WasteTypeInUseError();
    const before = {
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      hazardous: row.hazardous,
      unit: row.unit,
      position: row.position,
    };
    await this.commitNamed(
      this.ctx.db
        .update(wasteType)
        .set({ ...this.values(input), updatedAt: this.ctx.now(), updatedBy: principal.userId })
        .where(eq(wasteType.id, id)),
      ...(input.position ? this.reorder(rows, id, input.position) : []),
      this.audit(tenant.id, principal, 'waste_type.updated', id, before, input),
    );
    return this.dto(tenant.id, id);
  }

  async setStatus(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    status: 'active' | 'retired',
  ): Promise<WasteTypeDto> {
    const row = await this.find(tenant.id, id);
    if (!row) throw new NotFoundError();
    if (row.status !== status)
      await this.commitNamed(
        this.ctx.db
          .update(wasteType)
          .set({ status, updatedAt: this.ctx.now(), updatedBy: principal.userId })
          .where(eq(wasteType.id, id)),
        this.audit(
          tenant.id,
          principal,
          status === 'retired' ? 'waste_type.retired' : 'waste_type.reactivated',
          id,
          { status: row.status },
          { status },
        ),
      );
    return this.dto(tenant.id, id);
  }
}
