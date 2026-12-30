import {
  type createSavedFilterRequestSchema,
  type FilterList,
  generateId,
  normalizeSearchText,
  parseListFilters,
  PROJECT_ONLY_FILTERS,
  SAVED_FILTER_LIMITS,
  type SavedFilterDto,
  type updateSavedFilterRequestSchema,
} from '@hse/shared';
import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError, ValidationError } from '../../core/errors/app-error';
import type { Database } from '../../database/client';
import { UnitOfWork } from '../../database/unit-of-work';
import type { PermissionResolver } from '../identity';
import { SavedFilterLimitError, SavedFilterNameTakenError } from './search.errors';
import { savedFilter, type SavedFilterRow } from './search.schema';

export interface SavedFilterDeps {
  db: Database;
  resolver: PermissionResolver;
  clock: () => number;
}

type CreateInput = z.output<typeof createSavedFilterRequestSchema>;
type UpdateInput = z.output<typeof updateSavedFilterRequestSchema>;

function toDto(row: SavedFilterRow): SavedFilterDto {
  const { values, dropped } = parseListFilters(row.listKey, row.params);
  return {
    id: row.id,
    list: row.listKey,
    projectId: row.projectId,
    name: row.name,
    params: { ...values },
    dropped,
    isDefault: row.isDefault,
  };
}

function isUnique(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause)
    if (/UNIQUE constraint failed/i.test(e.message)) return true;
  return false;
}

/** US-081 (T-163): a user's own filters. They give access to nothing: each list has its rules. */
export class SavedFilterService {
  constructor(private readonly deps: SavedFilterDeps) {}

  private own(tenant: TenantCompany, principal: Principal) {
    return and(eq(savedFilter.companyId, tenant.id), eq(savedFilter.userId, principal.userId));
  }

  async list(
    tenant: TenantCompany,
    principal: Principal,
    list: FilterList,
    projectId?: string,
  ): Promise<SavedFilterDto[]> {
    const rows = await this.deps.db
      .select()
      .from(savedFilter)
      .where(
        and(
          this.own(tenant, principal),
          eq(savedFilter.listKey, list),
          or(
            isNull(savedFilter.projectId),
            projectId ? eq(savedFilter.projectId, projectId) : undefined,
          ),
        ),
      )
      .orderBy(asc(savedFilter.nameKey))
      .all();
    return rows.map(toDto);
  }

  /** Only valid values are kept; the project only when a value belongs to it. */
  private async checked(
    tenant: TenantCompany,
    principal: Principal,
    list: FilterList,
    params: Record<string, string>,
    projectId: string | null,
  ): Promise<{ params: Record<string, string>; projectId: string | null }> {
    const { values, dropped } = parseListFilters(list, params);
    if (dropped.length > 0)
      throw new ValidationError(
        dropped.map((name) => ({ path: `params.${name}`, message: 'invalid' })),
      );
    const kept: Record<string, string> = { ...values };
    if (Object.keys(kept).length === 0)
      throw new ValidationError([{ path: 'params', message: 'required' }]);
    if (!PROJECT_ONLY_FILTERS.some((name) => name in kept))
      return { params: kept, projectId: null };
    if (!projectId) throw new ValidationError([{ path: 'projectId', message: 'required' }]);
    const granted = await this.deps.resolver.projectPermissions(
      principal.userId,
      tenant.id,
      projectId,
    );
    if (!granted.has('projects.view')) throw new NotFoundError();
    return { params: kept, projectId };
  }

  /** US-081 FR-4: one default per list; the old one goes in the same batch. */
  private clearDefault(tenant: TenantCompany, principal: Principal, list: FilterList, id: string) {
    return this.deps.db
      .update(savedFilter)
      .set({ isDefault: false })
      .where(
        and(
          this.own(tenant, principal),
          eq(savedFilter.listKey, list),
          eq(savedFilter.isDefault, true),
          ne(savedFilter.id, id),
        ),
      );
  }

  async create(
    tenant: TenantCompany,
    principal: Principal,
    input: CreateInput,
  ): Promise<SavedFilterDto> {
    const checked = await this.checked(
      tenant,
      principal,
      input.list,
      input.params,
      input.projectId ?? null,
    );
    const count = await this.deps.db
      .select({ n: sql<number>`count(*)` })
      .from(savedFilter)
      .where(and(this.own(tenant, principal), eq(savedFilter.listKey, input.list)))
      .get();
    if ((count?.n ?? 0) >= SAVED_FILTER_LIMITS.perList) throw new SavedFilterLimitError();
    const id = generateId();
    const now = new Date(this.deps.clock());
    const row: SavedFilterRow = {
      id,
      companyId: tenant.id,
      userId: principal.userId,
      listKey: input.list,
      ...checked,
      name: input.name,
      nameKey: normalizeSearchText(input.name),
      isDefault: input.isDefault,
      createdAt: now,
      createdBy: principal.userId,
      updatedAt: now,
      updatedBy: principal.userId,
    };
    await this.save([
      ...(input.isDefault ? [this.clearDefault(tenant, principal, input.list, id)] : []),
      this.deps.db.insert(savedFilter).values(row),
    ]);
    return toDto(row);
  }

  async update(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: UpdateInput,
  ): Promise<SavedFilterDto> {
    const row = await this.find(tenant, principal, id);
    const checked = input.params
      ? await this.checked(
          tenant,
          principal,
          row.listKey,
          input.params,
          input.projectId ?? row.projectId,
        )
      : {};
    const next: SavedFilterRow = {
      ...row,
      ...checked,
      ...(input.name === undefined
        ? {}
        : { name: input.name, nameKey: normalizeSearchText(input.name) }),
      isDefault: input.isDefault ?? row.isDefault,
      updatedAt: new Date(this.deps.clock()),
      updatedBy: principal.userId,
    };
    await this.save([
      ...(next.isDefault ? [this.clearDefault(tenant, principal, row.listKey, id)] : []),
      this.deps.db
        .update(savedFilter)
        .set({
          name: next.name,
          nameKey: next.nameKey,
          params: next.params,
          projectId: next.projectId,
          isDefault: next.isDefault,
          updatedAt: next.updatedAt,
          updatedBy: next.updatedBy,
        })
        .where(and(this.own(tenant, principal), eq(savedFilter.id, id))),
    ]);
    return toDto(next);
  }

  async remove(tenant: TenantCompany, principal: Principal, id: string): Promise<void> {
    await this.find(tenant, principal, id);
    await this.deps.db
      .delete(savedFilter)
      .where(and(this.own(tenant, principal), eq(savedFilter.id, id)));
  }

  private async find(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
  ): Promise<SavedFilterRow> {
    const row = await this.deps.db
      .select()
      .from(savedFilter)
      .where(and(this.own(tenant, principal), eq(savedFilter.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  private async save(statements: Parameters<UnitOfWork['add']>): Promise<void> {
    try {
      await new UnitOfWork(this.deps.db).add(...statements).commit();
    } catch (error) {
      if (isUnique(error)) throw new SavedFilterNameTakenError();
      throw error;
    }
  }
}
