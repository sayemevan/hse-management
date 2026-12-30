import {
  generateId,
  type LocalizedText,
  normalizeSearchText,
  TOOLBOX_TALK_LIMITS,
  TOOLBOX_TALK_TOPIC_SEEDS,
  type ToolboxTalkTopicDto,
  type ToolboxTalkTopicListQuery,
  type ToolboxTalkTopicRequest,
  type UpdateToolboxTalkTopicRequest,
} from '@hse/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { NotFoundError } from '../../core/errors/app-error';
import { UnitOfWork } from '../../database/unit-of-work';
import { file as fileTable, type OpenedFile } from '../../platform/file-storage';
import type { ToolboxTalkContext } from './toolbox-talk-context';
import { ToolboxTalkTopicLimitError } from './toolbox-talk.errors';
import { toolboxTalk, toolboxTalkTopic, type ToolboxTalkTopicRow } from './toolbox-talk.schema';

function searchKeyOf(title: LocalizedText, points: readonly LocalizedText[]): string {
  return normalizeSearchText(
    [title.en, title.ar, ...points.flatMap((p) => [p.en, p.ar])].filter(Boolean).join(' '),
  );
}

/** US-086 (O-234, O-235): the company's topic library. */
export class ToolboxTalkTopicService {
  constructor(private readonly ctx: ToolboxTalkContext) {}

  /** O-235: the twelve topics, once per company (the unique seed index makes it safe to race). */
  async ensureSeeded(companyId: string): Promise<void> {
    const existing = await this.ctx.db
      .select({ id: toolboxTalkTopic.id })
      .from(toolboxTalkTopic)
      .where(and(eq(toolboxTalkTopic.companyId, companyId), sql`${toolboxTalkTopic.seedKey} IS NOT NULL`))
      .limit(1)
      .all();
    if (existing.length > 0) return;
    const now = new Date(this.ctx.now());
    const work = new UnitOfWork(this.ctx.db);
    for (const seed of TOOLBOX_TALK_TOPIC_SEEDS) {
      work.add(
        this.ctx.db
          .insert(toolboxTalkTopic)
          .values({
            id: generateId(),
            companyId,
            title: seed.title,
            keyPoints: seed.keyPoints,
            category: seed.category,
            durationMinutes: seed.durationMinutes,
            referenceFileId: null,
            status: 'active',
            searchKey: searchKeyOf(seed.title, seed.keyPoints),
            seedKey: seed.seedKey,
            createdAt: now,
            createdBy: null,
            updatedAt: now,
            updatedBy: null,
          })
          .onConflictDoNothing(),
      );
    }
    await work.commit();
  }

  async find(companyId: string, id: string): Promise<ToolboxTalkTopicRow | undefined> {
    return this.ctx.db
      .select()
      .from(toolboxTalkTopic)
      .where(and(eq(toolboxTalkTopic.companyId, companyId), eq(toolboxTalkTopic.id, id)))
      .get();
  }

  private async toDtos(rows: readonly ToolboxTalkTopicRow[]): Promise<ToolboxTalkTopicDto[]> {
    const ids = rows.map((r) => r.id);
    const fileIds = rows.flatMap((r) => (r.referenceFileId ? [r.referenceFileId] : []));
    const [counts, files] = await Promise.all([
      ids.length === 0
        ? []
        : this.ctx.db
            .select({ topicId: toolboxTalk.topicId, count: sql<number>`count(*)` })
            .from(toolboxTalk)
            .where(inArray(toolboxTalk.topicId, ids))
            .groupBy(toolboxTalk.topicId)
            .all(),
      fileIds.length === 0
        ? []
        : this.ctx.db
            .select({ id: fileTable.id, fileName: fileTable.fileName, sizeBytes: fileTable.sizeBytes })
            .from(fileTable)
            .where(inArray(fileTable.id, fileIds))
            .all(),
    ]);
    const countOf = new Map(counts.map((c) => [c.topicId, c.count]));
    const fileOf = new Map(files.map((f) => [f.id, f]));
    return rows.map((row) => {
      const ref = row.referenceFileId ? fileOf.get(row.referenceFileId) : undefined;
      return {
        id: row.id,
        title: row.title,
        keyPoints: row.keyPoints,
        category: row.category,
        durationMinutes: row.durationMinutes,
        status: row.status,
        seeded: row.seedKey !== null,
        referenceFile: ref ? { fileName: ref.fileName, sizeBytes: ref.sizeBytes } : null,
        talkCount: countOf.get(row.id) ?? 0,
        updatedAt: row.updatedAt.getTime(),
      };
    });
  }

  async list(
    tenant: TenantCompany,
    query: ToolboxTalkTopicListQuery & { activeOnly?: boolean },
  ): Promise<ToolboxTalkTopicDto[]> {
    await this.ensureSeeded(tenant.id);
    const conditions = [eq(toolboxTalkTopic.companyId, tenant.id)];
    if (query.activeOnly) conditions.push(eq(toolboxTalkTopic.status, 'active'));
    else if (query.status) conditions.push(eq(toolboxTalkTopic.status, query.status));
    if (query.category) conditions.push(eq(toolboxTalkTopic.category, query.category));
    if (query.search) {
      const pattern = `%${normalizeSearchText(query.search).replace(/[%_]/g, '')}%`;
      conditions.push(sql`${toolboxTalkTopic.searchKey} LIKE ${pattern}`);
    }
    const rows = await this.ctx.db
      .select()
      .from(toolboxTalkTopic)
      .where(and(...conditions))
      .orderBy(asc(toolboxTalkTopic.category), asc(toolboxTalkTopic.searchKey))
      .all();
    return this.toDtos(rows);
  }

  async detail(tenant: TenantCompany, id: string): Promise<ToolboxTalkTopicDto> {
    const row = await this.find(tenant.id, id);
    if (!row) throw new NotFoundError();
    const [dto] = await this.toDtos([row]);
    if (!dto) throw new NotFoundError();
    return dto;
  }

  async create(
    tenant: TenantCompany,
    principal: Principal,
    input: ToolboxTalkTopicRequest,
  ): Promise<ToolboxTalkTopicDto> {
    await this.ensureSeeded(tenant.id);
    const count = await this.ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(toolboxTalkTopic)
      .where(eq(toolboxTalkTopic.companyId, tenant.id))
      .get();
    if ((count?.count ?? 0) >= TOOLBOX_TALK_LIMITS.topicsMax)
      throw new ToolboxTalkTopicLimitError(TOOLBOX_TALK_LIMITS.topicsMax);
    const now = new Date(this.ctx.now());
    const title = input.title as LocalizedText;
    const keyPoints = input.keyPoints as LocalizedText[];
    const row: ToolboxTalkTopicRow = {
      id: generateId(),
      companyId: tenant.id,
      title,
      keyPoints,
      category: input.category,
      durationMinutes: input.durationMinutes ?? null,
      referenceFileId: null,
      status: 'active',
      searchKey: searchKeyOf(title, keyPoints),
      seedKey: null,
      createdAt: now,
      createdBy: principal.userId,
      updatedAt: now,
      updatedBy: principal.userId,
    };
    await new UnitOfWork(this.ctx.db)
      .add(
        this.ctx.db.insert(toolboxTalkTopic).values(row),
        this.ctx.audit.entry({
          action: 'toolbox_talk_topic.created',
          actorUserId: principal.userId,
          companyId: tenant.id,
          entityType: 'toolbox_talk_topic',
          entityId: row.id,
          newValue: { title: title.en ?? title.ar, category: row.category },
        }),
      )
      .commit();
    return this.detail(tenant, row.id);
  }

  async update(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    input: UpdateToolboxTalkTopicRequest,
  ): Promise<ToolboxTalkTopicDto> {
    const row = await this.find(tenant.id, id);
    if (!row) throw new NotFoundError();
    const title = (input.title as LocalizedText | undefined) ?? row.title;
    const keyPoints = (input.keyPoints as LocalizedText[] | undefined) ?? row.keyPoints;
    const next = {
      title,
      keyPoints,
      category: input.category ?? row.category,
      durationMinutes: input.durationMinutes === undefined ? row.durationMinutes : input.durationMinutes,
      searchKey: searchKeyOf(title, keyPoints),
      updatedAt: new Date(this.ctx.now()),
      updatedBy: principal.userId,
    };
    await new UnitOfWork(this.ctx.db)
      .add(
        this.ctx.db.update(toolboxTalkTopic).set(next).where(eq(toolboxTalkTopic.id, id)),
        this.ctx.audit.entry({
          action: 'toolbox_talk_topic.updated',
          actorUserId: principal.userId,
          companyId: tenant.id,
          entityType: 'toolbox_talk_topic',
          entityId: id,
          oldValue: { title: row.title, category: row.category },
          newValue: { title, category: next.category },
        }),
      )
      .commit();
    return this.detail(tenant, id);
  }

  async setStatus(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    status: 'active' | 'retired',
  ): Promise<ToolboxTalkTopicDto> {
    const row = await this.find(tenant.id, id);
    if (!row) throw new NotFoundError();
    if (row.status !== status)
      await new UnitOfWork(this.ctx.db)
        .add(
          this.ctx.db
            .update(toolboxTalkTopic)
            .set({ status, updatedAt: new Date(this.ctx.now()), updatedBy: principal.userId })
            .where(eq(toolboxTalkTopic.id, id)),
          this.ctx.audit.entry({
            action: status === 'retired' ? 'toolbox_talk_topic.retired' : 'toolbox_talk_topic.reactivated',
            actorUserId: principal.userId,
            companyId: tenant.id,
            entityType: 'toolbox_talk_topic',
            entityId: id,
          }),
        )
        .commit();
    return this.detail(tenant, id);
  }

  async setFile(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
    upload: File,
  ): Promise<ToolboxTalkTopicDto> {
    const row = await this.find(tenant.id, id);
    if (!row) throw new NotFoundError();
    const stored = await this.ctx.files.store({
      companyId: tenant.id,
      category: 'toolbox_talk_topic_file',
      uploadedBy: principal.userId,
      file: upload,
      beforeWrite: this.ctx.storageCheck(tenant.id),
    });
    await new UnitOfWork(this.ctx.db)
      .add(
        stored.statement,
        this.ctx.db
          .update(toolboxTalkTopic)
          .set({ referenceFileId: stored.row.id, updatedAt: new Date(this.ctx.now()), updatedBy: principal.userId })
          .where(eq(toolboxTalkTopic.id, id)),
        this.ctx.audit.entry({
          action: 'toolbox_talk_topic.file_added',
          actorUserId: principal.userId,
          companyId: tenant.id,
          entityType: 'toolbox_talk_topic',
          entityId: id,
          newValue: { size: stored.row.sizeBytes },
        }),
      )
      .commit();
    return this.detail(tenant, id);
  }

  async openFile(tenant: TenantCompany, id: string): Promise<OpenedFile | null> {
    const row = await this.find(tenant.id, id);
    if (!row?.referenceFileId) return null;
    return this.ctx.files.open(row.referenceFileId, tenant.id);
  }
}
