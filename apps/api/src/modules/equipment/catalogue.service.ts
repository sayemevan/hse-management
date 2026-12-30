import {
  EMERGENCY_TEMPLATE_SEEDS,
  EQUIPMENT_CATEGORY_SEEDS,
  EQUIPMENT_LIMITS,
  EQUIPMENT_TEMPLATE_CATEGORY,
  EQUIPMENT_TEMPLATE_SEEDS,
  equipmentCategoryRequestSchema,
  type EquipmentCategoryDto,
  equipmentDefaultNotice,
  type EquipmentTemplateOptionDto,
  type EquipmentTemplateSeed,
  generateId,
  normalizeSearchText,
} from '@hse/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import { UnitOfWork } from '../../database/unit-of-work';
import { isSeedRace, SeedMarks } from '../../platform/seed-marks';
import { checklistContent, TemplateService } from '../inspection';
import { type EquipmentContext, errorText } from './equipment-context';
import { EquipmentLimitError, EquipmentTemplateRetiredError } from './equipment.errors';
import { equipment, equipmentCategory, type EquipmentCategoryRow } from './equipment.schema';

/** The mark of the US-108 categories. */
const EMERGENCY_CATEGORIES = 'equipment_categories.emergency';

type CategoryInput = z.output<typeof equipmentCategoryRequestSchema>;

const key = (value: string | null | undefined) => (value ? normalizeSearchText(value) : null);

/** US-095 (O-264): company equipment categories, and the O-271 starter templates. */
export class EquipmentCatalogueService {
  constructor(private readonly ctx: EquipmentContext) {}

  /** Seeds categories and templates on first use; the unique seed keys make it safe to race. */
  async ensureSeeded(companyId: string): Promise<void> {
    const { db } = this.ctx;
    const existing = await db
      .select({ id: equipmentCategory.id })
      .from(equipmentCategory)
      .where(eq(equipmentCategory.companyId, companyId))
      .limit(1)
      .get();
    if (existing) return this.addEmergencyCategories(companyId);
    const templates = await this.seedTemplates(companyId, [
      ...EQUIPMENT_TEMPLATE_SEEDS,
      ...EMERGENCY_TEMPLATE_SEEDS,
    ]);
    const now = this.ctx.now();
    const work = new UnitOfWork(db).add(
      new SeedMarks(db).mark(companyId, EMERGENCY_CATEGORIES, now),
    );
    EQUIPMENT_CATEGORY_SEEDS.forEach((seed, position) => {
      work.add(
        db
          .insert(equipmentCategory)
          .values(this.seedValues(companyId, seed, position, templates))
          .onConflictDoNothing(),
      );
    });
    try {
      await work.commit();
    } catch (error) {
      if (!isSeedRace(error)) throw error;
    }
  }

  private seedTemplates(
    companyId: string,
    seeds: readonly EquipmentTemplateSeed[],
  ): Promise<Map<string, string>> {
    return new TemplateService(this.ctx.deps).seedTemplates(
      { id: companyId },
      EQUIPMENT_TEMPLATE_CATEGORY,
      seeds.map((seed) => ({
        seedKey: seed.seedKey,
        nameEn: seed.nameEn,
        nameAr: seed.nameAr,
        content: checklistContent(seed),
      })),
    );
  }

  private seedValues(
    companyId: string,
    seed: (typeof EQUIPMENT_CATEGORY_SEEDS)[number],
    position: number,
    templates: ReadonlyMap<string, string>,
  ): typeof equipmentCategory.$inferInsert {
    const now = this.ctx.now();
    return {
      id: generateId(),
      companyId,
      nameEn: seed.nameEn,
      nameAr: seed.nameAr,
      nameKeyEn: key(seed.nameEn),
      nameKeyAr: key(seed.nameAr),
      status: 'active',
      // A template skipped because the company already uses its name has no default schedule.
      defaultSchedules: seed.schedules.flatMap(({ template, unit, count }) => {
        const templateId = templates.get(template);
        return templateId
          ? [{ templateId, unit, count, noticeDays: equipmentDefaultNotice(unit, count) }]
          : [];
      }),
      requiredCertificates: [...seed.certificates],
      emergency: seed.emergency ?? false,
      position,
      seedKey: seed.seedKey,
      createdAt: now,
      createdBy: null,
      updatedAt: now,
      updatedBy: null,
    };
  }

  /**
   * US-108 (O-300): the emergency categories, added once to a company that already has categories.
   * One whose name is taken, or that no longer fits, is skipped; the mark records it.
   */
  private async addEmergencyCategories(companyId: string): Promise<void> {
    const { db } = this.ctx;
    const marks = new SeedMarks(db);
    if (await marks.done(companyId, EMERGENCY_CATEGORIES)) return;
    const rows = await db
      .select()
      .from(equipmentCategory)
      .where(eq(equipmentCategory.companyId, companyId))
      .all();
    const seeds = EQUIPMENT_CATEGORY_SEEDS.filter(
      (seed) => seed.emergency && !rows.some((row) => row.seedKey === seed.seedKey),
    );
    const taken = new Set(rows.flatMap((row) => [row.nameKeyEn, row.nameKeyAr]));
    const templates = await this.seedTemplates(companyId, [
      ...EQUIPMENT_TEMPLATE_SEEDS,
      ...EMERGENCY_TEMPLATE_SEEDS,
    ]);
    const work = new UnitOfWork(db);
    const skipped: string[] = [];
    let position = Math.max(-1, ...rows.map((row) => row.position));
    let count = rows.length;
    for (const seed of seeds) {
      if (
        count >= EQUIPMENT_LIMITS.categoriesMax ||
        taken.has(key(seed.nameEn)) ||
        taken.has(key(seed.nameAr))
      ) {
        skipped.push(seed.seedKey);
        continue;
      }
      count += 1;
      position += 1;
      const values = this.seedValues(companyId, seed, position, templates);
      work.add(
        db.insert(equipmentCategory).values(values),
        this.ctx.audit.entry({
          action: 'equipment_category.seeded',
          actorUserId: null,
          companyId,
          entityType: 'equipment_category',
          entityId: values.id as string,
          newValue: { seedKey: seed.seedKey },
        }),
      );
    }
    work.add(marks.mark(companyId, EMERGENCY_CATEGORIES, this.ctx.now(), skipped));
    try {
      await work.commit();
    } catch (error) {
      if (!isSeedRace(error)) throw error;
    }
  }

  /** Active published templates for the forms, by name. */
  async templateOptions(companyId: string): Promise<EquipmentTemplateOptionDto[]> {
    return [...(await this.ctx.inspections.templates(companyId)).values()].flatMap((t) =>
      t.retired || !t.versionId
        ? []
        : [
            {
              id: t.id,
              versionId: t.versionId,
              nameEn: t.nameEn,
              nameAr: t.nameAr,
            },
          ],
    );
  }

  async category(companyId: string, id: string): Promise<EquipmentCategoryRow> {
    const row = await this.ctx.db
      .select()
      .from(equipmentCategory)
      .where(and(eq(equipmentCategory.companyId, companyId), eq(equipmentCategory.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  async categories(companyId: string): Promise<EquipmentCategoryDto[]> {
    await this.ensureSeeded(companyId);
    const [rows, counts] = await Promise.all([
      this.ctx.db
        .select()
        .from(equipmentCategory)
        .where(eq(equipmentCategory.companyId, companyId))
        .orderBy(asc(equipmentCategory.position))
        .all(),
      this.ctx.db
        .select({ categoryId: equipment.categoryId, n: sql<number>`count(*)` })
        .from(equipment)
        .where(eq(equipment.companyId, companyId))
        .groupBy(equipment.categoryId)
        .all(),
    ]);
    const countOf = new Map(counts.map((c) => [c.categoryId, c.n]));
    return rows.map((row) => ({
      id: row.id,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      status: row.status,
      defaultSchedules: row.defaultSchedules,
      requiredCertificates: row.requiredCertificates,
      emergency: row.emergency,
      equipmentCount: countOf.get(row.id) ?? 0,
    }));
  }

  private async dto(companyId: string, id: string): Promise<EquipmentCategoryDto> {
    const found = (await this.categories(companyId)).find((c) => c.id === id);
    if (!found) throw new NotFoundError();
    return found;
  }

  /** Only templates not already in the category are checked: a retired one may stay. */
  private async checkTemplates(
    companyId: string,
    input: CategoryInput,
    kept: ReadonlySet<string>,
  ): Promise<void> {
    const templates = await this.ctx.inspections.templates(companyId);
    input.defaultSchedules.forEach((schedule, index) => {
      if (kept.has(schedule.templateId)) return;
      const template = templates.get(schedule.templateId);
      if (!template)
        throw new ValidationError([
          {
            path: `defaultSchedules.${String(index)}.templateId`,
            message: 'unknown',
          },
        ]);
      if (template.retired) throw new EquipmentTemplateRetiredError();
    });
  }

  private values(input: CategoryInput) {
    return {
      nameEn: input.nameEn ?? null,
      nameAr: input.nameAr ?? null,
      nameKeyEn: key(input.nameEn),
      nameKeyAr: key(input.nameAr),
      defaultSchedules: input.defaultSchedules,
      requiredCertificates: [...new Set(input.requiredCertificates)],
      // Kept as it is when an older page doesn't send it.
      ...(input.emergency === undefined ? {} : { emergency: input.emergency }),
    };
  }

  private async commitNamed(work: UnitOfWork): Promise<void> {
    try {
      await work.commit();
    } catch (error) {
      if (errorText(error).includes('UNIQUE'))
        throw new ConflictError('This name is already used.');
      throw error;
    }
  }

  async createCategory(
    tenant: TenantCompany,
    principal: Principal,
    input: CategoryInput,
  ): Promise<EquipmentCategoryDto> {
    const existing = await this.categories(tenant.id);
    if (existing.length >= EQUIPMENT_LIMITS.categoriesMax)
      throw new EquipmentLimitError(EQUIPMENT_LIMITS.categoriesMax);
    await this.checkTemplates(tenant.id, input, new Set());
    const now = this.ctx.now();
    const id = generateId();
    await this.commitNamed(
      new UnitOfWork(this.ctx.db).add(
        this.ctx.db.insert(equipmentCategory).values({
          id,
          companyId: tenant.id,
          ...this.values(input),
          status: 'active',
          position: existing.length,
          seedKey: null,
          createdAt: now,
          createdBy: principal.userId,
          updatedAt: now,
          updatedBy: principal.userId,
        }),
        this.auditEntry(tenant.id, principal, 'equipment_category.created', id, null, input),
      ),
    );
    return this.dto(tenant.id, id);
  }

  private auditEntry(
    companyId: string,
    principal: Principal,
    action: `equipment_category.${'created' | 'updated' | 'retired' | 'reactivated'}`,
    id: string,
    oldValue: Record<string, unknown> | null = null,
    newValue: Record<string, unknown> | null = null,
  ) {
    return this.ctx.audit.entry({
      action,
      actorUserId: principal.userId,
      companyId,
      entityType: 'equipment_category',
      entityId: id,
      oldValue,
      newValue,
    });
  }

  async updateCategory(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: CategoryInput,
  ): Promise<EquipmentCategoryDto> {
    const row = await this.category(tenant.id, id);
    await this.checkTemplates(
      tenant.id,
      input,
      new Set(row.defaultSchedules.map((s) => s.templateId)),
    );
    await this.commitNamed(
      new UnitOfWork(this.ctx.db).add(
        this.ctx.db
          .update(equipmentCategory)
          .set({
            ...this.values(input),
            updatedAt: this.ctx.now(),
            updatedBy: principal.userId,
          })
          .where(eq(equipmentCategory.id, id)),
        this.auditEntry(
          tenant.id,
          principal,
          'equipment_category.updated',
          id,
          {
            nameEn: row.nameEn,
            nameAr: row.nameAr,
            defaultSchedules: row.defaultSchedules,
            requiredCertificates: row.requiredCertificates,
          },
          input,
        ),
      ),
    );
    return this.dto(tenant.id, id);
  }

  async setStatus(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    status: EquipmentCategoryRow['status'],
  ): Promise<EquipmentCategoryDto> {
    const row = await this.category(tenant.id, id);
    if (row.status !== status)
      await new UnitOfWork(this.ctx.db)
        .add(
          this.ctx.db
            .update(equipmentCategory)
            .set({
              status,
              updatedAt: this.ctx.now(),
              updatedBy: principal.userId,
            })
            .where(eq(equipmentCategory.id, id)),
          this.auditEntry(
            tenant.id,
            principal,
            status === 'retired' ? 'equipment_category.retired' : 'equipment_category.reactivated',
            id,
          ),
        )
        .commit();
    return this.dto(tenant.id, id);
  }
}
