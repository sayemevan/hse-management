import {
  generateId,
  normalizeSearchText,
  PPE_CATEGORY_SEEDS,
  PPE_ITEM_SEEDS,
  PPE_LIMITS,
  type PpeCategoryDto,
  type PpeCategoryRequest,
  type PpeItemDto,
  type PpeItemRequest,
  type UpdatePpeItemRequest,
} from '@hse/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import type { Database } from '../../database/client';
import { UnitOfWork } from '../../database/unit-of-work';
import type { AuditLogService } from '../../platform/audit-log';
import { PpeInUseError, PpeLimitError } from './ppe.errors';
import { ppeCategory, type PpeCategoryRow, ppeIssue, ppeItem, type PpeItemRow, ppeStock } from './ppe.schema';

const key = (value: string) => normalizeSearchText(value);

function uniqueError(error: unknown): boolean {
  return String((error as { message?: unknown } | null)?.message ?? error).includes('UNIQUE');
}

/** US-091 (O-249, O-250): the company PPE categories and catalogue. */
export class PpeCatalogueService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditLogService,
    private readonly clock: () => number,
  ) {}

  /** O-249, O-250: seeded on first use (the seed unique indexes make it safe to race). */
  async ensureSeeded(companyId: string): Promise<void> {
    const existing = await this.db
      .select({ id: ppeCategory.id })
      .from(ppeCategory)
      .where(and(eq(ppeCategory.companyId, companyId), sql`${ppeCategory.seedKey} IS NOT NULL`))
      .limit(1)
      .all();
    if (existing.length > 0) return;
    const now = new Date(this.clock());
    const work = new UnitOfWork(this.db);
    const ids = new Map<string, string>();
    PPE_CATEGORY_SEEDS.forEach((seed, position) => {
      const id = generateId();
      ids.set(seed.seedKey, id);
      work.add(
        this.db
          .insert(ppeCategory)
          .values({
            id,
            companyId,
            nameEn: seed.nameEn,
            nameAr: seed.nameAr,
            nameKeyEn: key(seed.nameEn),
            nameKeyAr: key(seed.nameAr),
            status: 'active',
            position,
            seedKey: seed.seedKey,
            createdAt: now,
            createdBy: null,
            updatedAt: now,
            updatedBy: null,
          })
          .onConflictDoNothing(),
      );
    });
    for (const seed of PPE_ITEM_SEEDS) {
      const categoryId = ids.get(seed.category);
      if (!categoryId) continue;
      work.add(
        this.db
          .insert(ppeItem)
          .values({
            id: generateId(),
            companyId,
            categoryId,
            nameEn: seed.nameEn,
            nameAr: seed.nameAr,
            nameKeyEn: key(seed.nameEn),
            nameKeyAr: key(seed.nameAr),
            standard: seed.standard,
            sizes: seed.sizes,
            serviceLifeDays: seed.serviceLifeDays,
            noticeDays: PPE_LIMITS.noticeDaysDefault,
            reusable: seed.reusable,
            status: 'active',
            seedKey: seed.seedKey,
            createdAt: now,
            createdBy: null,
            updatedAt: now,
            updatedBy: null,
          })
          .onConflictDoNothing(),
      );
    }
    try {
      await work.commit();
    } catch (error) {
      // A concurrent first use seeded the categories first.
      if (!uniqueError(error)) throw error;
    }
  }

  // ---- Categories ------------------------------------------------------------------------

  async category(companyId: string, id: string): Promise<PpeCategoryRow> {
    const row = await this.db
      .select()
      .from(ppeCategory)
      .where(and(eq(ppeCategory.companyId, companyId), eq(ppeCategory.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  async categories(companyId: string): Promise<PpeCategoryDto[]> {
    await this.ensureSeeded(companyId);
    const [rows, counts] = await Promise.all([
      this.db
        .select()
        .from(ppeCategory)
        .where(eq(ppeCategory.companyId, companyId))
        .orderBy(asc(ppeCategory.position), asc(ppeCategory.nameKeyEn))
        .all(),
      this.db
        .select({ categoryId: ppeItem.categoryId, count: sql<number>`count(*)` })
        .from(ppeItem)
        .where(eq(ppeItem.companyId, companyId))
        .groupBy(ppeItem.categoryId)
        .all(),
    ]);
    const countOf = new Map(counts.map((c) => [c.categoryId, c.count]));
    return rows.map((row) => ({
      id: row.id,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      status: row.status,
      seeded: row.seedKey !== null,
      itemCount: countOf.get(row.id) ?? 0,
    }));
  }

  private async categoryDto(companyId: string, id: string): Promise<PpeCategoryDto> {
    const found = (await this.categories(companyId)).find((c) => c.id === id);
    if (!found) throw new NotFoundError();
    return found;
  }

  private async commitNamed(work: UnitOfWork): Promise<void> {
    try {
      await work.commit();
    } catch (error) {
      if (uniqueError(error)) throw new ConflictError('This name is already used.');
      throw error;
    }
  }

  async createCategory(tenant: TenantCompany, principal: Principal, input: PpeCategoryRequest): Promise<PpeCategoryDto> {
    await this.ensureSeeded(tenant.id);
    const count = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(ppeCategory)
      .where(eq(ppeCategory.companyId, tenant.id))
      .get();
    if ((count?.n ?? 0) >= PPE_LIMITS.categoriesMax) throw new PpeLimitError(PPE_LIMITS.categoriesMax);
    const now = new Date(this.clock());
    const id = generateId();
    await this.commitNamed(
      new UnitOfWork(this.db).add(
        this.db.insert(ppeCategory).values({
          id,
          companyId: tenant.id,
          nameEn: input.nameEn.trim(),
          nameAr: input.nameAr.trim(),
          nameKeyEn: key(input.nameEn),
          nameKeyAr: key(input.nameAr),
          status: 'active',
          position: count?.n ?? 0,
          seedKey: null,
          createdAt: now,
          createdBy: principal.userId,
          updatedAt: now,
          updatedBy: principal.userId,
        }),
        this.audit.entry({
          action: 'ppe_category.created',
          actorUserId: principal.userId,
          companyId: tenant.id,
          entityType: 'ppe_category',
          entityId: id,
          newValue: { nameEn: input.nameEn },
        }),
      ),
    );
    return this.categoryDto(tenant.id, id);
  }

  async updateCategory(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: Partial<PpeCategoryRequest>,
  ): Promise<PpeCategoryDto> {
    const row = await this.category(tenant.id, id);
    const nameEn = input.nameEn?.trim() ?? row.nameEn;
    const nameAr = input.nameAr?.trim() ?? row.nameAr;
    await this.commitNamed(
      new UnitOfWork(this.db).add(
        this.db
          .update(ppeCategory)
          .set({
            nameEn,
            nameAr,
            nameKeyEn: key(nameEn),
            nameKeyAr: key(nameAr),
            updatedAt: new Date(this.clock()),
            updatedBy: principal.userId,
          })
          .where(eq(ppeCategory.id, id)),
        this.audit.entry({
          action: 'ppe_category.updated',
          actorUserId: principal.userId,
          companyId: tenant.id,
          entityType: 'ppe_category',
          entityId: id,
          oldValue: { nameEn: row.nameEn, nameAr: row.nameAr },
          newValue: { nameEn, nameAr },
        }),
      ),
    );
    return this.categoryDto(tenant.id, id);
  }

  async setCategoryStatus(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    status: 'active' | 'retired',
  ): Promise<PpeCategoryDto> {
    const row = await this.category(tenant.id, id);
    if (row.status !== status)
      await new UnitOfWork(this.db)
        .add(
          this.db
            .update(ppeCategory)
            .set({ status, updatedAt: new Date(this.clock()), updatedBy: principal.userId })
            .where(eq(ppeCategory.id, id)),
          this.audit.entry({
            action: status === 'retired' ? 'ppe_category.retired' : 'ppe_category.reactivated',
            actorUserId: principal.userId,
            companyId: tenant.id,
            entityType: 'ppe_category',
            entityId: id,
          }),
        )
        .commit();
    return this.categoryDto(tenant.id, id);
  }

  // ---- Items -----------------------------------------------------------------------------

  async item(companyId: string, id: string): Promise<PpeItemRow> {
    const row = await this.db
      .select()
      .from(ppeItem)
      .where(and(eq(ppeItem.companyId, companyId), eq(ppeItem.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  async itemsByIds(companyId: string, ids: readonly string[]): Promise<Map<string, PpeItemRow>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .select()
      .from(ppeItem)
      .where(and(eq(ppeItem.companyId, companyId), inArray(ppeItem.id, [...new Set(ids)])))
      .all();
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Sizes already stocked or issued (they can't be removed). */
  private async sizesInUse(itemIds: readonly string[]): Promise<Map<string, Set<string>>> {
    const result = new Map<string, Set<string>>();
    if (itemIds.length === 0) return result;
    const [stocked, issued] = await Promise.all([
      this.db
        .selectDistinct({ itemId: ppeStock.itemId, size: ppeStock.size })
        .from(ppeStock)
        .where(inArray(ppeStock.itemId, [...itemIds]))
        .all(),
      this.db
        .selectDistinct({ itemId: ppeIssue.itemId, size: ppeIssue.size })
        .from(ppeIssue)
        .where(inArray(ppeIssue.itemId, [...itemIds]))
        .all(),
    ]);
    for (const row of [...stocked, ...issued]) {
      const set = result.get(row.itemId) ?? new Set<string>();
      set.add(row.size);
      result.set(row.itemId, set);
    }
    return result;
  }

  async items(companyId: string, options: { activeOnly?: boolean } = {}): Promise<PpeItemDto[]> {
    await this.ensureSeeded(companyId);
    const rows = await this.db
      .select({ item: ppeItem })
      .from(ppeItem)
      .innerJoin(ppeCategory, eq(ppeCategory.id, ppeItem.categoryId))
      .where(
        and(
          eq(ppeItem.companyId, companyId),
          options.activeOnly ? and(eq(ppeItem.status, 'active'), eq(ppeCategory.status, 'active')) : undefined,
        ),
      )
      .orderBy(asc(ppeCategory.position), asc(ppeItem.nameKeyEn))
      .all();
    const inUse = await this.sizesInUse(rows.map((r) => r.item.id));
    return rows.map(({ item }) => this.itemDto(item, inUse.get(item.id)));
  }

  private itemDto(row: PpeItemRow, inUse: Set<string> | undefined): PpeItemDto {
    return {
      id: row.id,
      categoryId: row.categoryId,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      standard: row.standard,
      sizes: row.sizes,
      serviceLifeDays: row.serviceLifeDays,
      noticeDays: row.noticeDays,
      reusable: row.reusable,
      status: row.status,
      seeded: row.seedKey !== null,
      sizesInUse: [...(inUse ?? [])].filter((s) => s !== ''),
      inUse: (inUse?.size ?? 0) > 0,
    };
  }

  private async itemDtoOf(companyId: string, id: string): Promise<PpeItemDto> {
    const row = await this.item(companyId, id);
    return this.itemDto(row, (await this.sizesInUse([id])).get(id));
  }

  async createItem(tenant: TenantCompany, principal: Principal, input: PpeItemRequest): Promise<PpeItemDto> {
    await this.ensureSeeded(tenant.id);
    const category = await this.category(tenant.id, input.categoryId);
    if (category.status !== 'active') throw new ValidationError([{ path: 'categoryId', message: 'retired' }]);
    const count = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(ppeItem)
      .where(eq(ppeItem.companyId, tenant.id))
      .get();
    if ((count?.n ?? 0) >= PPE_LIMITS.itemsMax) throw new PpeLimitError(PPE_LIMITS.itemsMax);
    const now = new Date(this.clock());
    const id = generateId();
    await this.commitNamed(
      new UnitOfWork(this.db).add(
        this.db.insert(ppeItem).values({
          id,
          companyId: tenant.id,
          categoryId: category.id,
          nameEn: input.nameEn.trim(),
          nameAr: input.nameAr.trim(),
          nameKeyEn: key(input.nameEn),
          nameKeyAr: key(input.nameAr),
          standard: input.standard ?? null,
          sizes: (input.sizes ?? []).map((s) => s.trim()),
          serviceLifeDays: input.serviceLifeDays ?? null,
          noticeDays: input.noticeDays ?? PPE_LIMITS.noticeDaysDefault,
          reusable: input.reusable ?? false,
          status: 'active',
          seedKey: null,
          createdAt: now,
          createdBy: principal.userId,
          updatedAt: now,
          updatedBy: principal.userId,
        }),
        this.audit.entry({
          action: 'ppe_item.created',
          actorUserId: principal.userId,
          companyId: tenant.id,
          entityType: 'ppe_item',
          entityId: id,
          newValue: { nameEn: input.nameEn, sizes: input.sizes ?? [] },
        }),
      ),
    );
    return this.itemDtoOf(tenant.id, id);
  }

  async updateItem(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: UpdatePpeItemRequest,
  ): Promise<PpeItemDto> {
    const row = await this.item(tenant.id, id);
    const used = (await this.sizesInUse([id])).get(id) ?? new Set<string>();
    const next: Partial<PpeItemRow> = {};
    if (input.categoryId !== undefined && input.categoryId !== row.categoryId) {
      if (used.size > 0) throw new PpeInUseError();
      const category = await this.category(tenant.id, input.categoryId);
      if (category.status !== 'active') throw new ValidationError([{ path: 'categoryId', message: 'retired' }]);
      next.categoryId = category.id;
    }
    if (input.nameEn !== undefined) Object.assign(next, { nameEn: input.nameEn.trim(), nameKeyEn: key(input.nameEn) });
    if (input.nameAr !== undefined) Object.assign(next, { nameAr: input.nameAr.trim(), nameKeyAr: key(input.nameAr) });
    if (input.standard !== undefined) next.standard = input.standard ?? null;
    if (input.sizes !== undefined) {
      const sizes = input.sizes.map((s) => s.trim());
      const removed = [...used].filter((s) => !sizes.includes(s));
      // A one-size item in use can't become sized, and a size in use can't be removed.
      if (removed.length > 0) throw new PpeInUseError();
      next.sizes = sizes;
    }
    if (input.serviceLifeDays !== undefined) next.serviceLifeDays = input.serviceLifeDays ?? null;
    if (input.noticeDays !== undefined) next.noticeDays = input.noticeDays;
    if (input.reusable !== undefined) next.reusable = input.reusable;
    if (Object.keys(next).length > 0)
      await this.commitNamed(
        new UnitOfWork(this.db).add(
          this.db
            .update(ppeItem)
            .set({ ...next, updatedAt: new Date(this.clock()), updatedBy: principal.userId })
            .where(eq(ppeItem.id, id)),
          this.audit.entry({
            action: 'ppe_item.updated',
            actorUserId: principal.userId,
            companyId: tenant.id,
            entityType: 'ppe_item',
            entityId: id,
            newValue: { fields: Object.keys(next) },
          }),
        ),
      );
    return this.itemDtoOf(tenant.id, id);
  }

  async setItemStatus(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    status: 'active' | 'retired',
  ): Promise<PpeItemDto> {
    const row = await this.item(tenant.id, id);
    if (row.status !== status)
      await new UnitOfWork(this.db)
        .add(
          this.db
            .update(ppeItem)
            .set({ status, updatedAt: new Date(this.clock()), updatedBy: principal.userId })
            .where(eq(ppeItem.id, id)),
          this.audit.entry({
            action: status === 'retired' ? 'ppe_item.retired' : 'ppe_item.reactivated',
            actorUserId: principal.userId,
            companyId: tenant.id,
            entityType: 'ppe_item',
            entityId: id,
          }),
        )
        .commit();
    return this.itemDtoOf(tenant.id, id);
  }
}
