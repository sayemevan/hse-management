import {
  DOCUMENT_CATEGORY_SEEDS,
  DOCUMENT_LIMITS,
  type DocumentCategoryDto,
  type documentCategoryRequestSchema,
  generateId,
  normalizeSearchText,
} from '@hse/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, NotFoundError } from '../../core/errors/app-error';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import type { AuditAction } from '../../platform/audit-log';
import { isSeedRace, SeedMarks } from '../../platform/seed-marks';
import { type DocumentContext, errorText } from './document-context';
import { DocumentCategoryInactiveError, DocumentCategoryLimitError } from './document.errors';
import { document, documentCategory, type DocumentCategoryRow } from './document.schema';

type CategoryInput = z.output<typeof documentCategoryRequestSchema>;

const SEED_MARK = 'document_categories';
const key = (value: string | null | undefined) => (value ? normalizeSearchText(value) : null);

/** US-076 (O-311): the company's document categories. Retired, never deleted. */
export class DocumentCategoryService {
  constructor(private readonly ctx: DocumentContext) {}

  /** The starter list is added once: a renamed or retired category doesn't come back. */
  async rows(companyId: string): Promise<DocumentCategoryRow[]> {
    const marks = new SeedMarks(this.ctx.db);
    if (!(await marks.done(companyId, SEED_MARK))) {
      const now = this.ctx.now();
      try {
        await new UnitOfWork(this.ctx.db)
          .add(
            marks.mark(companyId, SEED_MARK, now),
            ...DOCUMENT_CATEGORY_SEEDS.map((seed, index) =>
              this.ctx.db.insert(documentCategory).values({
                id: generateId(),
                companyId,
                nameEn: seed.nameEn,
                nameAr: seed.nameAr,
                nameKeyEn: key(seed.nameEn),
                nameKeyAr: key(seed.nameAr),
                status: 'active',
                position: index + 1,
                seedKey: seed.seedKey,
                createdAt: now,
                createdBy: null,
                updatedAt: now,
                updatedBy: null,
              }),
            ),
          )
          .commit();
      } catch (error) {
        if (!isSeedRace(error)) throw error;
      }
    }
    return this.ctx.db
      .select()
      .from(documentCategory)
      .where(eq(documentCategory.companyId, companyId))
      .orderBy(asc(documentCategory.position), asc(documentCategory.createdAt))
      .all();
  }

  /** The category of a new or changed document. */
  async requireActive(companyId: string, id: string): Promise<DocumentCategoryRow | null> {
    const row = (await this.rows(companyId)).find((category) => category.id === id);
    if (row?.status === 'retired') throw new DocumentCategoryInactiveError();
    return row ?? null;
  }

  async list(companyId: string): Promise<DocumentCategoryDto[]> {
    const [rows, used] = await Promise.all([
      this.rows(companyId),
      this.ctx.db
        .select({ id: document.categoryId, n: sql<number>`count(*)` })
        .from(document)
        .where(eq(document.companyId, companyId))
        .groupBy(document.categoryId)
        .all(),
    ]);
    const counts = new Map(used.map((row) => [row.id, row.n]));
    return rows.map((row) => ({
      id: row.id,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      status: row.status,
      position: row.position,
      documents: counts.get(row.id) ?? 0,
    }));
  }

  private async dto(companyId: string, id: string): Promise<DocumentCategoryDto> {
    const found = (await this.list(companyId)).find((category) => category.id === id);
    if (!found) throw new NotFoundError();
    return found;
  }

  private audit(
    companyId: string,
    principal: Principal,
    action: AuditAction,
    id: string,
    oldValue: Record<string, unknown> | null,
    newValue: Record<string, unknown>,
  ): Statement {
    return this.ctx.audit.entry({
      action,
      actorUserId: principal.userId,
      companyId,
      entityType: 'document_category',
      entityId: id,
      oldValue,
      newValue,
    });
  }

  private values(input: CategoryInput) {
    return {
      nameEn: input.nameEn ?? null,
      nameAr: input.nameAr ?? null,
      nameKeyEn: key(input.nameEn),
      nameKeyAr: key(input.nameAr),
    };
  }

  private async commitNamed(...statements: Statement[]): Promise<void> {
    try {
      await new UnitOfWork(this.ctx.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (text.includes('UNIQUE')) {
        const arabic = text.includes('name_key_ar');
        throw new ConflictError('This name is already used.', {
          details: [{ path: arabic ? 'nameAr' : 'nameEn', message: 'taken' }],
        });
      }
      throw error;
    }
  }

  private reorder(rows: readonly DocumentCategoryRow[], id: string, position: number): Statement[] {
    const order = rows.filter((row) => row.id !== id).map((row) => row.id);
    order.splice(Math.min(position, order.length + 1) - 1, 0, id);
    return order.flatMap((rowId, index) =>
      rows.find((row) => row.id === rowId)?.position === index + 1
        ? []
        : [
            this.ctx.db
              .update(documentCategory)
              .set({ position: index + 1 })
              .where(eq(documentCategory.id, rowId)),
          ],
    );
  }

  async create(
    tenant: TenantCompany,
    principal: Principal,
    input: CategoryInput,
  ): Promise<DocumentCategoryDto> {
    const rows = await this.rows(tenant.id);
    if (rows.length >= DOCUMENT_LIMITS.categoriesMax) throw new DocumentCategoryLimitError();
    const now = this.ctx.now();
    const id = generateId();
    await this.commitNamed(
      this.ctx.db.insert(documentCategory).values({
        id,
        companyId: tenant.id,
        ...this.values(input),
        status: 'active',
        position: (rows.at(-1)?.position ?? 0) + 1,
        seedKey: null,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      }),
      ...(input.position ? this.reorder(rows, id, input.position) : []),
      this.audit(tenant.id, principal, 'document_category.created', id, null, input),
    );
    return this.dto(tenant.id, id);
  }

  async update(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: CategoryInput,
  ): Promise<DocumentCategoryDto> {
    const rows = await this.rows(tenant.id);
    const row = rows.find((r) => r.id === id);
    if (!row) throw new NotFoundError();
    await this.commitNamed(
      this.ctx.db
        .update(documentCategory)
        .set({ ...this.values(input), updatedAt: this.ctx.now(), updatedBy: principal.userId })
        .where(eq(documentCategory.id, id)),
      ...(input.position ? this.reorder(rows, id, input.position) : []),
      this.audit(
        tenant.id,
        principal,
        'document_category.updated',
        id,
        { nameEn: row.nameEn, nameAr: row.nameAr, position: row.position },
        input,
      ),
    );
    return this.dto(tenant.id, id);
  }

  async setStatus(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    status: 'active' | 'retired',
  ): Promise<DocumentCategoryDto> {
    const row = await this.ctx.db
      .select()
      .from(documentCategory)
      .where(and(eq(documentCategory.companyId, tenant.id), eq(documentCategory.id, id)))
      .get();
    if (!row) throw new NotFoundError();
    if (row.status !== status)
      await this.commitNamed(
        this.ctx.db
          .update(documentCategory)
          .set({ status, updatedAt: this.ctx.now(), updatedBy: principal.userId })
          .where(eq(documentCategory.id, id)),
        this.audit(
          tenant.id,
          principal,
          status === 'retired' ? 'document_category.retired' : 'document_category.reactivated',
          id,
          { status: row.status },
          { status },
        ),
      );
    return this.dto(tenant.id, id);
  }
}
