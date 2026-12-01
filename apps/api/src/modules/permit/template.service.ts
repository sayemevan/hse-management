import {
  generateId,
  type CreatePermitTemplateRequest,
  emptyPermitTemplateContent,
  PERMIT_LIMITS,
  type PermitTemplateContent,
  type PermitTemplateDto,
  permitTemplateIssues,
  type PermitTemplateListDto,
  type PermitTemplateOptionDto,
  type PermitTemplateSummaryDto,
  type PermitTemplateVersionDto,
  SEED_PERMIT_TEMPLATES,
  type UpdatePermitTemplateRequest,
} from "@hse/shared";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import type { Principal } from "../../core/auth/principal";
import type { TenantCompany } from "../../core/context/tenant";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../core/errors/app-error";
import { type Statement, UnitOfWork } from "../../database/unit-of-work";
import { userSummaries } from "../identity";
import type { PermitContext } from "./permit-context";
import {
  PermitLimitError,
  PermitTemplateInUseError,
  PermitTemplateInvalidError,
  PermitTemplateNameTakenError,
  PermitTemplateVersionLockedError,
} from "./permit.errors";
import {
  permit,
  permitTemplate,
  type PermitTemplateRow,
  permitTemplateVersion,
  type PermitTemplateVersionRow,
} from "./permit.schema";

const MANAGE = "permits.settings.manage";

export function nameKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function errorText(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error);
}

/** US-047 (T-104, O-209, O-210, O-232): permit templates and their versions. */
export class PermitTemplateService {
  constructor(private readonly ctx: PermitContext) {}

  private get db() {
    return this.ctx.db;
  }

  async canManage(
    tenant: Pick<TenantCompany, "id">,
    principal: Principal,
  ): Promise<boolean> {
    return (
      await this.ctx.resolver.companyPermissions(principal.userId, tenant.id)
    ).has(MANAGE);
  }

  private async assertManager(
    tenant: Pick<TenantCompany, "id">,
    principal: Principal,
  ): Promise<void> {
    if (!(await this.canManage(tenant, principal))) throw new ForbiddenError();
  }

  private auditEntry(
    principal: Principal,
    companyId: string,
    action: Parameters<PermitContext["audit"]["entry"]>[0]["action"],
    id: string,
    values: {
      oldValue?: Record<string, unknown>;
      newValue?: Record<string, unknown>;
    } = {},
  ): Statement {
    return this.ctx.audit.entry({
      action,
      actorUserId: principal.userId,
      companyId,
      entityType: "permit_template",
      entityId: id,
      oldValue: values.oldValue ?? null,
      newValue: values.newValue ?? null,
    });
  }

  /** O-210: the six templates, published as version 1, once per company; safe on every read. */
  async ensureSeeded(companyId: string): Promise<void> {
    const existing = await this.db
      .select({ id: permitTemplate.id })
      .from(permitTemplate)
      .where(
        and(
          eq(permitTemplate.companyId, companyId),
          isNotNull(permitTemplate.seedKey),
        ),
      )
      .limit(1)
      .get();
    if (existing) return;
    const now = new Date(this.ctx.now());
    const statements: Statement[] = [];
    for (const seed of SEED_PERMIT_TEMPLATES) {
      const templateId = generateId();
      const versionId = generateId();
      statements.push(
        this.db.insert(permitTemplate).values({
          id: templateId,
          companyId,
          nameEn: seed.name.en,
          nameAr: seed.name.ar,
          nameKeyEn: nameKey(seed.name.en),
          nameKeyAr: nameKey(seed.name.ar),
          descriptionEn: seed.description.en,
          descriptionAr: seed.description.ar,
          category: seed.category,
          status: "active",
          publishedVersionId: versionId,
          seedKey: seed.seedKey,
          version: 1,
          createdAt: now,
          createdBy: null,
          updatedAt: now,
          updatedBy: null,
        }),
        this.db.insert(permitTemplateVersion).values({
          id: versionId,
          companyId,
          templateId,
          versionNo: 1,
          state: "published",
          content: seed.content,
          changeNote: null,
          publishedAt: now,
          publishedBy: null,
          version: 1,
          createdAt: now,
          createdBy: null,
          updatedAt: now,
          updatedBy: null,
        }),
      );
    }
    try {
      await new UnitOfWork(this.db).add(...statements).commit();
    } catch (error) {
      // Another request seeded first (the unique seed key or names).
      if (!errorText(error).includes("UNIQUE")) throw error;
    }
  }

  async findTemplate(
    companyId: string,
    id: string,
  ): Promise<PermitTemplateRow | undefined> {
    return this.db
      .select()
      .from(permitTemplate)
      .where(
        and(eq(permitTemplate.companyId, companyId), eq(permitTemplate.id, id)),
      )
      .get();
  }

  async findVersion(
    companyId: string,
    id: string,
  ): Promise<PermitTemplateVersionRow | undefined> {
    return this.db
      .select()
      .from(permitTemplateVersion)
      .where(
        and(
          eq(permitTemplateVersion.companyId, companyId),
          eq(permitTemplateVersion.id, id),
        ),
      )
      .get();
  }

  private versionsOf(templateId: string): Promise<PermitTemplateVersionRow[]> {
    return this.db
      .select()
      .from(permitTemplateVersion)
      .where(eq(permitTemplateVersion.templateId, templateId))
      .orderBy(desc(permitTemplateVersion.versionNo))
      .all();
  }

  private async permitCounts(
    templateIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (templateIds.length === 0) return new Map();
    const rows = await this.db
      .select({ templateId: permit.templateId, n: sql<number>`count(*)` })
      .from(permit)
      .where(inArray(permit.templateId, [...templateIds]))
      .groupBy(permit.templateId)
      .all();
    return new Map(rows.map((r) => [r.templateId, r.n]));
  }

  private summary(
    row: PermitTemplateRow,
    versions: readonly PermitTemplateVersionRow[],
    permits: number,
  ): PermitTemplateSummaryDto {
    const published = versions.find((v) => v.id === row.publishedVersionId);
    return {
      id: row.id,
      name: { en: row.nameEn, ar: row.nameAr },
      description: { en: row.descriptionEn ?? "", ar: row.descriptionAr ?? "" },
      category: row.category,
      status: row.status,
      publishedVersionNo: published?.versionNo ?? null,
      publishedAt: published?.publishedAt?.getTime() ?? null,
      hasDraft: versions.some((v) => v.state === "draft"),
      permitCount: permits,
      seeded: row.seedKey !== null,
    };
  }

  async list(
    tenant: TenantCompany,
    principal: Principal,
  ): Promise<PermitTemplateListDto> {
    await this.assertManager(tenant, principal);
    await this.ensureSeeded(tenant.id);
    const rows = await this.db
      .select()
      .from(permitTemplate)
      .where(eq(permitTemplate.companyId, tenant.id))
      .orderBy(asc(permitTemplate.status), asc(permitTemplate.nameEn))
      .all();
    const ids = rows.map((r) => r.id);
    const versions =
      ids.length === 0
        ? []
        : await this.db
            .select()
            .from(permitTemplateVersion)
            .where(inArray(permitTemplateVersion.templateId, ids))
            .all();
    const counts = await this.permitCounts(ids);
    return {
      items: rows.map((row) =>
        this.summary(
          row,
          versions.filter((v) => v.templateId === row.id),
          counts.get(row.id) ?? 0,
        ),
      ),
      canManage: true,
    };
  }

  async detail(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
  ): Promise<PermitTemplateDto> {
    await this.assertManager(tenant, principal);
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    return this.toDto(row);
  }

  private async toDto(row: PermitTemplateRow): Promise<PermitTemplateDto> {
    const versions = await this.versionsOf(row.id);
    const counts = await this.permitCounts([row.id]);
    const draft = versions.find((v) => v.state === "draft") ?? null;
    const published =
      versions.find((v) => v.id === row.publishedVersionId) ?? null;
    const people = await userSummaries(
      this.db,
      versions.flatMap((v) => (v.publishedBy ? [v.publishedBy] : [])),
    );
    const versionDtos: PermitTemplateVersionDto[] = versions.map((v) => ({
      id: v.id,
      versionNo: v.versionNo,
      state: v.state,
      changeNote: v.changeNote,
      publishedAt: v.publishedAt?.getTime() ?? null,
      publishedBy: v.publishedBy
        ? { id: v.publishedBy, name: people.get(v.publishedBy)?.fullName ?? "" }
        : null,
    }));
    return {
      ...this.summary(row, versions, counts.get(row.id) ?? 0),
      draft: draft
        ? {
            id: draft.id,
            content: draft.content,
            version: draft.version,
            updatedAt: draft.updatedAt.getTime(),
          }
        : null,
      published: published
        ? {
            id: published.id,
            versionNo: published.versionNo,
            content: published.content,
          }
        : null,
      versions: versionDtos,
      issues: draft ? permitTemplateIssues(draft.content) : [],
      version: row.version,
    };
  }

  private async assertNamesFree(
    companyId: string,
    en: string,
    ar: string,
    exceptId?: string,
  ): Promise<void> {
    const rows = await this.db
      .select({
        id: permitTemplate.id,
        en: permitTemplate.nameKeyEn,
        ar: permitTemplate.nameKeyAr,
      })
      .from(permitTemplate)
      .where(eq(permitTemplate.companyId, companyId))
      .all();
    if (
      rows.some(
        (r) =>
          r.id !== exceptId && (r.en === nameKey(en) || r.ar === nameKey(ar)),
      )
    )
      throw new PermitTemplateNameTakenError();
  }

  async create(
    tenant: TenantCompany,
    principal: Principal,
    input: CreatePermitTemplateRequest,
  ): Promise<PermitTemplateDto> {
    await this.assertManager(tenant, principal);
    await this.ensureSeeded(tenant.id);
    const count = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(permitTemplate)
      .where(eq(permitTemplate.companyId, tenant.id))
      .get();
    if ((count?.n ?? 0) >= PERMIT_LIMITS.templatesMax)
      throw new PermitLimitError("templates", PERMIT_LIMITS.templatesMax);
    await this.assertNamesFree(tenant.id, input.nameEn, input.nameAr);
    return this.insertTemplate(tenant, principal, {
      nameEn: input.nameEn.trim(),
      nameAr: input.nameAr.trim(),
      descriptionEn: input.descriptionEn?.trim() || null,
      descriptionAr: input.descriptionAr?.trim() || null,
      category: input.category,
      content: emptyPermitTemplateContent(),
      audit: "permit_template.created",
      from: null,
    });
  }

  private async insertTemplate(
    tenant: TenantCompany,
    principal: Principal,
    values: Pick<
      PermitTemplateRow,
      "nameEn" | "nameAr" | "descriptionEn" | "descriptionAr" | "category"
    > & {
      content: PermitTemplateContent;
      audit: "permit_template.created" | "permit_template.duplicated";
      from: string | null;
    },
  ): Promise<PermitTemplateDto> {
    const id = generateId();
    const now = new Date(this.ctx.now());
    try {
      await new UnitOfWork(this.db)
        .add(
          this.db.insert(permitTemplate).values({
            id,
            companyId: tenant.id,
            nameEn: values.nameEn,
            nameAr: values.nameAr,
            nameKeyEn: nameKey(values.nameEn),
            nameKeyAr: nameKey(values.nameAr),
            descriptionEn: values.descriptionEn,
            descriptionAr: values.descriptionAr,
            category: values.category,
            status: "active",
            publishedVersionId: null,
            seedKey: null,
            version: 1,
            createdAt: now,
            createdBy: principal.userId,
            updatedAt: now,
            updatedBy: principal.userId,
          }),
          this.db.insert(permitTemplateVersion).values({
            id: generateId(),
            companyId: tenant.id,
            templateId: id,
            versionNo: 1,
            state: "draft",
            content: values.content,
            changeNote: null,
            publishedAt: null,
            publishedBy: null,
            version: 1,
            createdAt: now,
            createdBy: principal.userId,
            updatedAt: now,
            updatedBy: principal.userId,
          }),
          this.auditEntry(principal, tenant.id, values.audit, id, {
            newValue: {
              nameEn: values.nameEn,
              nameAr: values.nameAr,
              category: values.category,
              from: values.from,
            },
          }),
        )
        .commit();
    } catch (error) {
      if (errorText(error).includes("UNIQUE"))
        throw new PermitTemplateNameTakenError();
      throw error;
    }
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    return this.toDto(row);
  }

  async update(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: UpdatePermitTemplateRequest,
  ): Promise<PermitTemplateDto> {
    await this.assertManager(tenant, principal);
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    const next: Partial<PermitTemplateRow> = {};
    if (input.nameEn !== undefined) {
      next.nameEn = input.nameEn.trim();
      next.nameKeyEn = nameKey(input.nameEn);
    }
    if (input.nameAr !== undefined) {
      next.nameAr = input.nameAr.trim();
      next.nameKeyAr = nameKey(input.nameAr);
    }
    if (input.descriptionEn !== undefined)
      next.descriptionEn = input.descriptionEn?.trim() || null;
    if (input.descriptionAr !== undefined)
      next.descriptionAr = input.descriptionAr?.trim() || null;
    if (input.category !== undefined && input.category !== row.category) {
      // The category is part of every permit's identity: fixed once a version is published.
      if (row.publishedVersionId !== null)
        throw new PermitTemplateVersionLockedError();
      next.category = input.category;
    }
    await this.assertNamesFree(
      tenant.id,
      next.nameEn ?? row.nameEn,
      next.nameAr ?? row.nameAr,
      row.id,
    );
    const now = new Date(this.ctx.now());
    await new UnitOfWork(this.db)
      .add(
        this.db
          .update(permitTemplate)
          .set({
            ...next,
            version: row.version + 1,
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(eq(permitTemplate.id, row.id)),
        this.auditEntry(
          principal,
          tenant.id,
          "permit_template.updated",
          row.id,
          {
            oldValue: {
              nameEn: row.nameEn,
              nameAr: row.nameAr,
              category: row.category,
            },
            newValue: {
              nameEn: next.nameEn,
              nameAr: next.nameAr,
              category: next.category,
            },
          },
        ),
      )
      .commit();
    return this.detail(tenant, principal, id);
  }

  /** "Edit": opens the single draft, copied from the published version (O-232). */
  async openDraft(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
  ): Promise<PermitTemplateDto> {
    await this.assertManager(tenant, principal);
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    const versions = await this.versionsOf(row.id);
    if (versions.some((v) => v.state === "draft")) return this.toDto(row);
    const published = versions.find((v) => v.id === row.publishedVersionId);
    const now = new Date(this.ctx.now());
    try {
      await this.db.insert(permitTemplateVersion).values({
        id: generateId(),
        companyId: tenant.id,
        templateId: row.id,
        versionNo: (versions[0]?.versionNo ?? 0) + 1,
        state: "draft",
        content: published?.content ?? emptyPermitTemplateContent(),
        changeNote: null,
        publishedAt: null,
        publishedBy: null,
        version: 1,
        createdAt: now,
        createdBy: principal.userId,
        updatedAt: now,
        updatedBy: principal.userId,
      });
    } catch (error) {
      if (!errorText(error).includes("UNIQUE")) throw error;
    }
    return this.toDto(row);
  }

  async saveDraft(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: { content: PermitTemplateContent; version: number },
  ): Promise<PermitTemplateDto> {
    await this.assertManager(tenant, principal);
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    const draft = (await this.versionsOf(row.id)).find(
      (v) => v.state === "draft",
    );
    if (!draft) throw new PermitTemplateVersionLockedError();
    if (draft.version !== input.version)
      throw new ConflictError("Someone else changed this template. Reload it.");
    const now = new Date(this.ctx.now());
    const result = await this.db
      .update(permitTemplateVersion)
      .set({
        content: input.content,
        version: draft.version + 1,
        updatedAt: now,
        updatedBy: principal.userId,
      })
      .where(
        and(
          eq(permitTemplateVersion.id, draft.id),
          eq(permitTemplateVersion.version, draft.version),
          eq(permitTemplateVersion.state, "draft"),
        ),
      )
      .run();
    if (result.meta.changes === 0)
      throw new ConflictError("Someone else changed this template. Reload it.");
    await new UnitOfWork(this.db)
      .add(
        this.ctx.audit.entry({
          action: "permit_template.draft_saved",
          actorUserId: principal.userId,
          companyId: tenant.id,
          entityType: "permit_template",
          entityId: row.id,
          oldValue: null,
          newValue: {
            versionNo: draft.versionNo,
            fields: input.content.fields.length,
            steps: input.content.steps.length,
          },
        }),
      )
      .commit();
    return this.toDto(row);
  }

  async discardDraft(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
  ): Promise<PermitTemplateDto> {
    await this.assertManager(tenant, principal);
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    const draft = (await this.versionsOf(row.id)).find(
      (v) => v.state === "draft",
    );
    if (!draft) return this.toDto(row);
    // A template without a published version keeps its draft (it would have no content at all).
    if (row.publishedVersionId === null)
      throw new PermitTemplateVersionLockedError();
    await new UnitOfWork(this.db)
      .add(
        this.db
          .delete(permitTemplateVersion)
          .where(eq(permitTemplateVersion.id, draft.id)),
        this.auditEntry(
          principal,
          tenant.id,
          "permit_template.draft_discarded",
          row.id,
          {
            oldValue: { versionNo: draft.versionNo },
          },
        ),
      )
      .commit();
    return this.toDto(row);
  }

  async publish(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: { changeNote?: string | null; version: number },
  ): Promise<PermitTemplateDto> {
    await this.assertManager(tenant, principal);
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    const draft = (await this.versionsOf(row.id)).find(
      (v) => v.state === "draft",
    );
    if (!draft) throw new PermitTemplateVersionLockedError();
    if (draft.version !== input.version)
      throw new ConflictError("Someone else changed this template. Reload it.");
    const issues = permitTemplateIssues(draft.content);
    if (issues.length > 0) throw new PermitTemplateInvalidError(issues);
    const now = new Date(this.ctx.now());
    const statements: Statement[] = [];
    if (row.publishedVersionId)
      statements.push(
        this.db
          .update(permitTemplateVersion)
          .set({
            state: "superseded",
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(eq(permitTemplateVersion.id, row.publishedVersionId)),
      );
    statements.push(
      this.db
        .update(permitTemplateVersion)
        .set({
          state: "published",
          changeNote: input.changeNote ?? null,
          publishedAt: now,
          publishedBy: principal.userId,
          version: draft.version + 1,
          updatedAt: now,
          updatedBy: principal.userId,
        })
        .where(
          and(
            eq(permitTemplateVersion.id, draft.id),
            eq(permitTemplateVersion.version, draft.version),
          ),
        ),
      this.db
        .update(permitTemplate)
        .set({
          publishedVersionId: draft.id,
          version: row.version + 1,
          updatedAt: now,
          updatedBy: principal.userId,
        })
        .where(eq(permitTemplate.id, row.id)),
      this.auditEntry(
        principal,
        tenant.id,
        "permit_template.published",
        row.id,
        {
          newValue: {
            versionNo: draft.versionNo,
            changeNote: input.changeNote ?? null,
          },
        },
      ),
    );
    await new UnitOfWork(this.db).add(...statements).commit();
    return this.detail(tenant, principal, id);
  }

  async duplicate(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
  ): Promise<PermitTemplateDto> {
    await this.assertManager(tenant, principal);
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    const versions = await this.versionsOf(row.id);
    const source =
      versions.find((v) => v.state === "draft") ??
      versions.find((v) => v.id === row.publishedVersionId) ??
      null;
    const taken = await this.db
      .select({ en: permitTemplate.nameKeyEn, ar: permitTemplate.nameKeyAr })
      .from(permitTemplate)
      .where(eq(permitTemplate.companyId, tenant.id))
      .all();
    let n = 1;
    let en = `${row.nameEn} (copy)`.slice(0, PERMIT_LIMITS.templateNameMax);
    let ar = `${row.nameAr} (نسخة)`.slice(0, PERMIT_LIMITS.templateNameMax);
    while (taken.some((t) => t.en === nameKey(en) || t.ar === nameKey(ar))) {
      n += 1;
      en = `${row.nameEn} (copy ${String(n)})`.slice(
        0,
        PERMIT_LIMITS.templateNameMax,
      );
      ar = `${row.nameAr} (نسخة ${String(n)})`.slice(
        0,
        PERMIT_LIMITS.templateNameMax,
      );
    }
    if (taken.length >= PERMIT_LIMITS.templatesMax)
      throw new PermitLimitError("templates", PERMIT_LIMITS.templatesMax);
    return this.insertTemplate(tenant, principal, {
      nameEn: en,
      nameAr: ar,
      descriptionEn: row.descriptionEn,
      descriptionAr: row.descriptionAr,
      category: row.category,
      content: source?.content ?? emptyPermitTemplateContent(),
      audit: "permit_template.duplicated",
      from: row.id,
    });
  }

  async setStatus(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    status: "active" | "retired",
  ): Promise<PermitTemplateDto> {
    await this.assertManager(tenant, principal);
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    if (row.status === status) return this.toDto(row);
    const now = new Date(this.ctx.now());
    await new UnitOfWork(this.db)
      .add(
        this.db
          .update(permitTemplate)
          .set({
            status,
            version: row.version + 1,
            updatedAt: now,
            updatedBy: principal.userId,
          })
          .where(eq(permitTemplate.id, row.id)),
        this.auditEntry(
          principal,
          tenant.id,
          status === "retired"
            ? "permit_template.retired"
            : "permit_template.reactivated",
          row.id,
        ),
      )
      .commit();
    return this.detail(tenant, principal, id);
  }

  /** O-232: only a template never published and never used can be deleted. */
  async remove(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
  ): Promise<void> {
    await this.assertManager(tenant, principal);
    const row = await this.findTemplate(tenant.id, id);
    if (!row) throw new NotFoundError();
    const counts = await this.permitCounts([row.id]);
    if (row.publishedVersionId !== null || (counts.get(row.id) ?? 0) > 0)
      throw new PermitTemplateInUseError();
    await new UnitOfWork(this.db)
      .add(
        this.db
          .delete(permitTemplateVersion)
          .where(eq(permitTemplateVersion.templateId, row.id)),
        this.db.delete(permitTemplate).where(eq(permitTemplate.id, row.id)),
        this.auditEntry(
          principal,
          tenant.id,
          "permit_template.deleted",
          row.id,
          {
            oldValue: { nameEn: row.nameEn, nameAr: row.nameAr },
          },
        ),
      )
      .commit();
  }

  async version(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    versionId: string,
  ) {
    await this.assertManager(tenant, principal);
    const found = await this.findVersion(tenant.id, versionId);
    if (!found || found.templateId !== id) throw new NotFoundError();
    return {
      id: found.id,
      versionNo: found.versionNo,
      state: found.state,
      content: found.content,
    };
  }

  /** US-048: active templates with a published version, for requesters. */
  async options(companyId: string): Promise<PermitTemplateOptionDto[]> {
    await this.ensureSeeded(companyId);
    const rows = await this.db
      .select({ template: permitTemplate, version: permitTemplateVersion })
      .from(permitTemplate)
      .innerJoin(
        permitTemplateVersion,
        eq(permitTemplateVersion.id, permitTemplate.publishedVersionId),
      )
      .where(
        and(
          eq(permitTemplate.companyId, companyId),
          eq(permitTemplate.status, "active"),
        ),
      )
      .orderBy(asc(permitTemplate.category), asc(permitTemplate.nameEn))
      .all();
    return rows.map(({ template, version }) => ({
      id: template.id,
      name: { en: template.nameEn, ar: template.nameAr },
      description: {
        en: template.descriptionEn ?? "",
        ar: template.descriptionAr ?? "",
      },
      category: template.category,
      versionNo: version.versionNo,
      riskAssessment: version.content.riskAssessment,
      maxHours: version.content.validity.maxHours,
    }));
  }
}
