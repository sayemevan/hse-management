import {
  generateId,
  type HazardTypeDto,
  type HazardTypeListDto,
  type HazardTypeRequest,
  RISK_ASSESSMENT_LIMITS,
  SEED_HAZARD_TYPES,
} from "@hse/shared";
import { and, asc, eq } from "drizzle-orm";

import type { Principal } from "../../core/auth/principal";
import type { TenantCompany } from "../../core/context/tenant";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../core/errors/app-error";
import type { RequestMeta } from "../../core/http/request-meta";
import type { Database } from "../../database/client";
import { type Statement, UnitOfWork } from "../../database/unit-of-work";
import { type AuditAction, AuditLogService } from "../../platform/audit-log";
import type { PermissionResolver } from "../identity";
import { HazardTypeNameTakenError } from "./risk-assessment.errors";
import {
  riskAssessmentHazard,
  riskHazardType,
  type RiskHazardTypeRow,
} from "./risk-assessment.schema";

export interface HazardTypeDeps {
  db: Database;
  meta: RequestMeta;
  clock: () => number;
  resolver: PermissionResolver;
}

const MANAGE = "risk_assessments.settings.manage";

function nameKey(value: string | null | undefined): string | null {
  const trimmed = value?.trim().toLowerCase().replace(/\s+/g, " ");
  return trimmed ? trimmed : null;
}

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** O-189: the company list of hazard types, seeded on first use (the O-141 list pattern). */
export class HazardTypeService {
  private readonly audit: AuditLogService;

  constructor(private readonly deps: HazardTypeDeps) {
    this.audit = new AuditLogService(deps.db, deps.meta, deps.clock);
  }

  private get db(): Database {
    return this.deps.db;
  }

  private now(): Date {
    return new Date(this.deps.clock());
  }

  async canManage(
    tenant: Pick<TenantCompany, "id">,
    principal: Principal,
  ): Promise<boolean> {
    return (
      await this.deps.resolver.companyPermissions(principal.userId, tenant.id)
    ).has(MANAGE);
  }

  /** Readers: managers and whoever can prepare or view assessments on any project. */
  async assertReader(
    tenant: TenantCompany,
    principal: Principal,
  ): Promise<void> {
    if (await this.canManage(tenant, principal)) return;
    for (const code of [
      "projects.risk_assessments.prepare",
      "projects.risk_assessments.view",
    ]) {
      const access = await this.deps.resolver.projectAccess(
        principal.userId,
        tenant.id,
        code,
      );
      if (access.allProjects || access.projectIds.length > 0) return;
    }
    throw new ForbiddenError();
  }

  private async assertManager(
    tenant: TenantCompany,
    principal: Principal,
  ): Promise<void> {
    if (!(await this.canManage(tenant, principal))) throw new ForbiddenError();
  }

  private auditEntry(
    principal: Principal,
    tenant: TenantCompany,
    action: AuditAction,
    id: string,
    values: {
      oldValue?: Record<string, unknown>;
      newValue?: Record<string, unknown>;
    } = {},
  ): Statement {
    return this.audit.entry({
      action,
      actorUserId: principal.userId,
      companyId: tenant.id,
      entityType: "risk_hazard_type",
      entityId: id,
      oldValue: values.oldValue ?? null,
      newValue: values.newValue ?? null,
    });
  }

  /** Seeds the 15 hazard types on first use; safe on every read. */
  async ensureSeeded(companyId: string): Promise<void> {
    const existing = await this.db
      .select({ id: riskHazardType.id })
      .from(riskHazardType)
      .where(eq(riskHazardType.companyId, companyId))
      .limit(1)
      .get();
    if (existing) return;
    const now = this.now();
    try {
      await new UnitOfWork(this.db)
        .add(
          ...SEED_HAZARD_TYPES.map((item, index) =>
            this.db
              .insert(riskHazardType)
              .values({
                id: generateId(),
                companyId,
                nameEn: item.en,
                nameAr: item.ar,
                nameKeyEn: nameKey(item.en),
                nameKeyAr: nameKey(item.ar),
                position: index + 1,
                active: true,
                seedKey: item.key,
                createdAt: now,
                createdBy: null,
                updatedAt: now,
                updatedBy: null,
              })
              .onConflictDoNothing(),
          ),
        )
        .commit();
    } catch (error) {
      const text = String(
        (error as { message?: unknown } | null)?.message ?? error,
      );
      if (!text.includes("UNIQUE")) throw error;
    }
  }

  rows(companyId: string): Promise<RiskHazardTypeRow[]> {
    return this.db
      .select()
      .from(riskHazardType)
      .where(eq(riskHazardType.companyId, companyId))
      .orderBy(asc(riskHazardType.position))
      .all();
  }

  async byIds(
    companyId: string,
    ids: readonly string[],
  ): Promise<Map<string, RiskHazardTypeRow>> {
    if (ids.length === 0) return new Map();
    const rows = await this.rows(companyId);
    const wanted = new Set(ids);
    return new Map(rows.filter((r) => wanted.has(r.id)).map((r) => [r.id, r]));
  }

  private async inUse(companyId: string): Promise<Set<string>> {
    const rows = await this.db
      .selectDistinct({ id: riskAssessmentHazard.hazardTypeId })
      .from(riskAssessmentHazard)
      .where(eq(riskAssessmentHazard.companyId, companyId))
      .all();
    return new Set(rows.map((r) => r.id));
  }

  private dto(row: RiskHazardTypeRow, inUse: boolean): HazardTypeDto {
    return {
      id: row.id,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      active: row.active,
      position: row.position,
      inUse,
    };
  }

  async list(
    tenant: TenantCompany,
    principal: Principal,
  ): Promise<HazardTypeListDto> {
    await this.assertReader(tenant, principal);
    await this.ensureSeeded(tenant.id);
    const [rows, used, canManage] = await Promise.all([
      this.rows(tenant.id),
      this.inUse(tenant.id),
      this.canManage(tenant, principal),
    ]);
    return {
      items: rows.map((row) => this.dto(row, used.has(row.id))),
      canManage,
    };
  }

  private names(input: HazardTypeRequest): {
    en: string | null;
    ar: string | null;
  } {
    return { en: clean(input.nameEn), ar: clean(input.nameAr) };
  }

  private assertUnique(
    rows: readonly RiskHazardTypeRow[],
    names: { en: string | null; ar: string | null },
    exceptId?: string,
  ): void {
    const en = nameKey(names.en);
    const ar = nameKey(names.ar);
    const clash = rows.some(
      (row) =>
        row.id !== exceptId &&
        ((en !== null && (row.nameKeyEn === en || row.nameKeyAr === en)) ||
          (ar !== null && (row.nameKeyAr === ar || row.nameKeyEn === ar))),
    );
    if (clash) throw new HazardTypeNameTakenError();
  }

  private async find(
    companyId: string,
    id: string,
  ): Promise<RiskHazardTypeRow> {
    const row = await this.db
      .select()
      .from(riskHazardType)
      .where(
        and(eq(riskHazardType.companyId, companyId), eq(riskHazardType.id, id)),
      )
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  async create(
    tenant: TenantCompany,
    principal: Principal,
    input: HazardTypeRequest,
  ): Promise<HazardTypeDto> {
    await this.assertManager(tenant, principal);
    await this.ensureSeeded(tenant.id);
    const names = this.names(input);
    const rows = await this.rows(tenant.id);
    if (rows.length >= RISK_ASSESSMENT_LIMITS.hazardTypesMax) {
      throw new ValidationError([{ path: "nameEn", message: "limitReached" }]);
    }
    this.assertUnique(rows, names);
    const now = this.now();
    const id = generateId();
    await new UnitOfWork(this.db)
      .add(
        this.db.insert(riskHazardType).values({
          id,
          companyId: tenant.id,
          nameEn: names.en,
          nameAr: names.ar,
          nameKeyEn: nameKey(names.en),
          nameKeyAr: nameKey(names.ar),
          position: (rows.at(-1)?.position ?? 0) + 1,
          active: true,
          seedKey: null,
          createdAt: now,
          createdBy: principal.userId,
          updatedAt: now,
          updatedBy: principal.userId,
        }),
        this.auditEntry(principal, tenant, "risk_hazard_type.created", id, {
          newValue: names,
        }),
      )
      .commit();
    return this.dto(await this.find(tenant.id, id), false);
  }

  async update(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: HazardTypeRequest,
  ): Promise<HazardTypeDto> {
    await this.assertManager(tenant, principal);
    const row = await this.find(tenant.id, id);
    const names = this.names(input);
    this.assertUnique(await this.rows(tenant.id), names, id);
    const next = {
      nameEn: names.en,
      nameAr: names.ar,
      nameKeyEn: nameKey(names.en),
      nameKeyAr: nameKey(names.ar),
    };
    await new UnitOfWork(this.db)
      .add(
        this.db
          .update(riskHazardType)
          .set({ ...next, updatedAt: this.now(), updatedBy: principal.userId })
          .where(eq(riskHazardType.id, id)),
        this.auditEntry(principal, tenant, "risk_hazard_type.updated", id, {
          oldValue: { en: row.nameEn, ar: row.nameAr },
          newValue: names,
        }),
      )
      .commit();
    return this.dto({ ...row, ...next }, (await this.inUse(tenant.id)).has(id));
  }

  async move(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    direction: "up" | "down",
  ): Promise<void> {
    await this.assertManager(tenant, principal);
    const rows = await this.rows(tenant.id);
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) throw new NotFoundError();
    const current = rows[index];
    const other = rows[direction === "up" ? index - 1 : index + 1];
    if (!current || !other) return;
    const update = (rowId: string, position: number) =>
      this.db
        .update(riskHazardType)
        .set({ position, updatedAt: this.now(), updatedBy: principal.userId })
        .where(eq(riskHazardType.id, rowId));
    await new UnitOfWork(this.db)
      .add(
        update(current.id, other.position),
        update(other.id, current.position),
        this.auditEntry(principal, tenant, "risk_hazard_type.moved", id, {
          newValue: { direction },
        }),
      )
      .commit();
  }

  async setActive(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    active: boolean,
  ): Promise<HazardTypeDto> {
    await this.assertManager(tenant, principal);
    const row = await this.find(tenant.id, id);
    await new UnitOfWork(this.db)
      .add(
        this.db
          .update(riskHazardType)
          .set({ active, updatedAt: this.now(), updatedBy: principal.userId })
          .where(eq(riskHazardType.id, id)),
        this.auditEntry(
          principal,
          tenant,
          active
            ? "risk_hazard_type.reactivated"
            : "risk_hazard_type.deactivated",
          id,
        ),
      )
      .commit();
    return this.dto({ ...row, active }, (await this.inUse(tenant.id)).has(id));
  }
}
