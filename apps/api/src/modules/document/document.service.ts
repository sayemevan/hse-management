import {
  addIsoDays,
  type createDocumentRequestSchema,
  type deleteDocumentRequestSchema,
  type DeletedDocumentDto,
  type DeletedDocumentPageDto,
  type deletedDocumentsQuerySchema,
  DOCUMENT_CONTENT_TYPES,
  DOCUMENT_LIMITS,
  type DocumentAccessOptionsDto,
  type documentAccessRequestSchema,
  documentAccessRoles,
  type DocumentCategoryRefDto,
  documentDaysLeft,
  type DocumentDownloadDto,
  documentDownloadName,
  type DocumentDto,
  documentFileType,
  type DocumentLibraryAccessDto,
  type DocumentListQuery,
  type DocumentOptionsDto,
  type DocumentPageDto,
  documentReference,
  documentRecoveryEnds,
  EXPIRY_WARNING_DAYS,
  expiryState,
  type DocumentSummaryDto,
  type DocumentVersionDto,
  generateId,
  type moveDocumentsRequestSchema,
  type newVersionRequestSchema,
  normalizeSearchText,
  recordNumberFor,
  type RestoredDocumentDto,
  type reuseVersionRequestSchema,
  type updateDocumentRequestSchema,
  zonedDayStart,
  zonedIsoDate,
} from '@hse/shared';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import type { Statement } from '../../database/unit-of-work';
import type { FileRow, OpenedFile } from '../../platform/file-storage';
import { searchCondition } from '../../platform/search';
import { EmergencyDirectory } from '../emergency';
import { ProjectArchivedError, ProjectDirectory, withRecordNumber } from '../project';
import { RiskAssessmentDirectory } from '../risk-assessment';
import { DocumentCategoryService } from './category.service';
import { documentAccess, reachOfViewer, visibleCondition } from './document-access';
import {
  type DocumentContext,
  type Library,
  type LoadedDocument,
} from './document-context';
import {
  DocumentLimitError,
  DocumentRecoveryEndedError,
  DocumentSameFileError,
  DocumentVersionLimitError,
} from './document.errors';
import {
  document,
  documentFolder,
  documentFollower,
  documentGrant,
  type DocumentRow,
  documentVersion,
  type DocumentVersionRow,
} from './document.schema';
import { DocumentFolderService, pathOf } from './folder.service';

type CreateInput = z.output<typeof createDocumentRequestSchema>;
type UpdateInput = z.output<typeof updateDocumentRequestSchema>;
type VersionInput = z.output<typeof newVersionRequestSchema>;
type ReuseInput = z.output<typeof reuseVersionRequestSchema>;
type AccessInput = z.output<typeof documentAccessRequestSchema>;
type DeleteInput = z.output<typeof deleteDocumentRequestSchema>;
type MoveInput = z.output<typeof moveDocumentsRequestSchema>;
type DeletedQuery = z.output<typeof deletedDocumentsQuerySchema>;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const DOWNLOADS_SHOWN = 200;

const ms = (date: Date) => date.getTime();
const jsonIds = (ids: readonly string[]) =>
  sql`(select value from json_each(${JSON.stringify(ids)}))`;

export function documentHref(projectId: string | null, id: string): string {
  return projectId ? `/projects/${projectId}/documents/${id}` : `/documents/${id}`;
}

/** T-159: what a search for the document looks through. */
function searchKeyOf(
  row: Pick<DocumentRow, 'title' | 'ownNumber' | 'description' | 'tags'>,
  fileName: string,
): string {
  return normalizeSearchText(
    [row.title, row.ownNumber, row.tags.join(' '), fileName, row.description]
      .filter(Boolean)
      .join(' '),
  );
}

/** PLT-43, US-075 – US-078, US-111, US-112: the documents of one library. */
export class DocumentService {
  readonly categories: DocumentCategoryService;
  readonly folders: DocumentFolderService;

  constructor(readonly ctx: DocumentContext) {
    this.categories = new DocumentCategoryService(ctx);
    this.folders = new DocumentFolderService(ctx);
  }

  // ---- Reading ---------------------------------------------------------------------------

  private inLibrary({ tenant, project }: Pick<Library, 'tenant' | 'project'>): SQL[] {
    return [
      eq(document.companyId, tenant.id),
      project ? eq(document.projectId, project.id) : isNull(document.projectId),
    ];
  }

  private visible(library: Library): SQL[] {
    return [
      ...this.inLibrary(library),
      visibleCondition(reachOfViewer(library.viewer, library.project?.id ?? null)),
    ];
  }

  private today({ tenant }: Pick<Library, 'tenant'>): string {
    return zonedIsoDate(this.ctx.deps.clock(), tenant.timeZone);
  }

  /** US-074 FR-3: the same days as the badges. */
  private expiryCondition(library: Library, expiry: DocumentListQuery['expiry']) {
    const today = this.today(library);
    if (expiry === 'expired') return lt(document.expiresOn, today);
    if (expiry === 'expiring')
      return and(
        gte(document.expiresOn, today),
        lte(document.expiresOn, addIsoDays(today, EXPIRY_WARNING_DAYS)),
      );
    return undefined;
  }

  private libraryAccess({ viewer, project }: Library): DocumentLibraryAccessDto {
    const open = project?.status !== 'archived';
    return {
      upload: open && viewer.upload,
      manage: open && viewer.manage,
      restore: viewer.restore,
    };
  }

  private async summaries(
    library: Library,
    rows: readonly DocumentRow[],
  ): Promise<DocumentSummaryDto[]> {
    if (rows.length === 0) return [];
    const [versions, categories, folders] = await Promise.all([
      this.ctx.currentVersions(rows),
      this.categories.rows(library.tenant.id),
      this.folders.rows(library),
    ]);
    const person = await this.ctx.people([...versions.values()].map((v) => v.createdBy));
    const open = library.project?.status !== 'archived';
    return rows.flatMap((row) => {
      const version = versions.get(row.id);
      const category = categories.find((c) => c.id === row.categoryId);
      if (!version || !category) return [];
      const folder = folders.find((f) => f.id === row.folderId);
      const { manage, upload } = library.viewer;
      return [
        {
          id: row.id,
          projectId: row.projectId,
          reference: documentReference(library.project?.code ?? null, row.number),
          ownNumber: row.ownNumber,
          title: row.title,
          category: { id: category.id, nameEn: category.nameEn, nameAr: category.nameAr },
          folder: folder ? { id: folder.id, name: folder.name } : null,
          tags: row.tags,
          access: row.access,
          versionId: version.id,
          versionNumber: version.number,
          fileType: documentFileType(version.contentType),
          sizeBytes: version.sizeBytes,
          versionBy: person(version.createdBy),
          versionAt: ms(version.createdAt),
          expiresOn: row.expiresOn,
          expiryState: expiryState(row.expiresOn, this.today(library)),
          can: {
            update:
              open && (manage || (upload && row.createdBy === library.principal.userId)),
            manage: open && manage,
          },
        },
      ];
    });
  }

  async list(library: Library, query: DocumentListQuery): Promise<DocumentPageDto> {
    const { timeZone } = library.tenant;
    const filters: (SQL | undefined)[] = [
      query.category ? eq(document.categoryId, query.category) : undefined,
      query.tag
        ? sql`exists (select 1 from json_each(${document.tags}) t where t.value = ${query.tag} or lower(t.value) = lower(${query.tag}))`
        : undefined,
      query.type
        ? inArray(documentVersion.contentType, [...DOCUMENT_CONTENT_TYPES[query.type]])
        : undefined,
      query.uploader ? eq(documentVersion.createdBy, query.uploader) : undefined,
      query.from
        ? gte(documentVersion.createdAt, new Date(zonedDayStart(query.from, timeZone)))
        : undefined,
      query.to
        ? lt(documentVersion.createdAt, new Date(zonedDayStart(addIsoDays(query.to, 1), timeZone)))
        : undefined,
      query.access ? eq(document.access, query.access) : undefined,
      this.expiryCondition(library, query.expiry),
      query.checksum
        ? sql`exists (select 1 from document_version v where v.document_id = ${document}.id and v.checksum = ${query.checksum})`
        : undefined,
    ];
    if (query.search) {
      const number = recordNumberFor('document', query.search);
      const text = searchCondition(document.searchKey, query.search);
      filters.push(number === null ? text : or(eq(document.number, number), text));
    }
    const active = filters.some((filter) => filter !== undefined);
    const folders = await this.folders.list(library);
    const folderRows = active ? [] : await this.folders.rows(library);
    const folder = query.folder && !active ? query.folder : null;
    if (folder && !folderRows.some((row) => row.id === folder)) throw new NotFoundError();
    const where = and(
      ...this.visible(library),
      ...filters,
      active
        ? undefined
        : folder
          ? eq(document.folderId, folder)
          : // A document whose folder is gone is on the top level (US-076).
            or(
              isNull(document.folderId),
              sql`not exists (select 1 from ${documentFolder} where ${documentFolder}.id = ${document.folderId})`,
            ),
    );
    const order = {
      newest: [desc(documentVersion.createdAt), desc(document.id)],
      title: [sql`${document.title} collate nocase`, asc(document.number)],
      number: [asc(document.number)],
    }[query.sort];
    const joined = eq(documentVersion.id, document.currentVersionId);
    const [rows, total] = await Promise.all([
      this.ctx.db
        .select({ row: document })
        .from(document)
        .innerJoin(documentVersion, joined)
        .where(where)
        .orderBy(...order)
        .limit(query.limit)
        .offset(query.offset)
        .all(),
      this.ctx.db
        .select({ n: sql<number>`count(*)` })
        .from(document)
        .innerJoin(documentVersion, joined)
        .where(where)
        .get(),
    ]);
    return {
      items: await this.summaries(
        library,
        rows.map(({ row }) => row),
      ),
      total: total?.n ?? 0,
      folders: active ? [] : folders.filter((f) => f.parentId === folder),
      path: pathOf(folderRows, folder).map((f) => ({ id: f.id, name: f.name })),
      access: this.libraryAccess(library),
    };
  }

  /** What the list and the forms offer. Tags and people come from visible documents only. */
  async options(library: Library): Promise<DocumentOptionsDto> {
    const visible = and(...this.visible(library));
    const [categories, folders, tags, uploaders, elsewhere] = await Promise.all([
      this.categories.rows(library.tenant.id),
      this.folders.list(library),
      this.ctx.db
        .select({ value: sql<string>`t.value` })
        .from(sql`${document}, json_each(${document.tags}) t`)
        .where(visible)
        .groupBy(sql`t.value`)
        .orderBy(sql`count(*) desc, t.value`)
        .limit(200)
        .all(),
      this.ctx.db
        .selectDistinct({ id: documentVersion.createdBy })
        .from(document)
        .innerJoin(documentVersion, eq(documentVersion.id, document.currentVersionId))
        .where(visible)
        .limit(200)
        .all(),
      this.elsewhere(library),
    ]);
    const person = await this.ctx.people(uploaders.map((row) => row.id));
    const refs = (status: 'active' | 'retired'): DocumentCategoryRefDto[] =>
      categories
        .filter((row) => row.status === status)
        .map((row) => ({ id: row.id, nameEn: row.nameEn, nameAr: row.nameAr }));
    return {
      categories: refs('active'),
      retiredCategories: refs('retired'),
      folders,
      tags: tags.map((row) => row.value),
      uploaders: uploaders
        .flatMap((row) => person(row.id) ?? [])
        .sort((a, b) => a.name.localeCompare(b.name)),
      elsewhere,
      access: this.libraryAccess(library),
    };
  }

  /** O-310: what other modules keep for this project, for readers who may open it there. */
  private async elsewhere({
    tenant,
    project,
    principal,
  }: Library): Promise<DocumentOptionsDto['elsewhere']> {
    if (!project) return { emergencyPlan: null, riskAssessments: null };
    const { resolver } = this.ctx.deps;
    const granted = await resolver.projectPermissions(principal.userId, tenant.id, project.id);
    const [plan, approved] = await Promise.all([
      granted.has('projects.emergency.view')
        ? new EmergencyDirectory(this.ctx.db, resolver).currentPlan(tenant.id, project.id)
        : null,
      granted.has('projects.risk_assessments.view')
        ? new RiskAssessmentDirectory(this.ctx.db, resolver).countApproved(tenant.id, project.id)
        : 0,
    ]);
    return {
      emergencyPlan: plan
        ? { revision: plan.revision, href: `/projects/${project.id}/emergency/plan` }
        : null,
      riskAssessments:
        approved > 0 ? { approved, href: `/projects/${project.id}/risk-assessments` } : null,
    };
  }

  private versionRows(documentId: string): Promise<DocumentVersionRow[]> {
    return this.ctx.db
      .select()
      .from(documentVersion)
      .where(eq(documentVersion.documentId, documentId))
      .orderBy(desc(documentVersion.number))
      .all();
  }

  async detail(library: Library, id: string): Promise<DocumentDto> {
    return this.toDto(library, await this.ctx.loadVisible(library, id));
  }

  private async toDto(
    library: Library,
    { row, facts, access }: LoadedDocument,
  ): Promise<DocumentDto> {
    const [[summary], versions, follower, members] = await Promise.all([
      this.summaries(library, [row]),
      this.versionRows(row.id),
      this.ctx.db
        .select({ userId: documentFollower.userId })
        .from(documentFollower)
        .where(
          and(
            eq(documentFollower.documentId, row.id),
            eq(documentFollower.userId, library.principal.userId),
          ),
        )
        .get(),
      access.manage && row.access === 'restricted' ? this.ctx.members(library) : null,
    ]);
    if (!summary) throw new NotFoundError();
    const managers = members
      ? [...members.values()].filter((member) => member.manage).map((member) => member.userId)
      : [];
    const person = await this.ctx.people([
      row.createdBy,
      ...versions.map((v) => v.createdBy),
      ...facts.userIds,
      ...managers,
    ]);
    return {
      ...summary,
      projectCode: library.project?.code ?? null,
      projectName: library.project?.name ?? null,
      description: row.description,
      createdBy: person(row.createdBy),
      createdAt: ms(row.createdAt),
      versions: versions.map(
        (v): DocumentVersionDto => ({
          id: v.id,
          number: v.number,
          note: v.note,
          reusedFrom: v.reusedFrom,
          fileName: v.fileName,
          fileType: documentFileType(v.contentType),
          contentType: v.contentType,
          sizeBytes: v.sizeBytes,
          createdBy: person(v.createdBy),
          createdAt: ms(v.createdAt),
        }),
      ),
      following: follower !== undefined,
      restriction: members
        ? {
            roles: [...facts.roles],
            people: facts.userIds.flatMap((userId) => {
              const found = person(userId);
              return found ? [{ ...found, hasLibraryAccess: members.has(userId) }] : [];
            }),
          }
        : null,
      managers: managers.flatMap((userId) => person(userId)?.name ?? []).sort(),
      locked: library.project?.status === 'archived',
      version: row.version,
    };
  }

  // ---- Upload and edit (US-075) ----------------------------------------------------------

  private grantRows(documentId: string, input: Pick<AccessInput, 'access' | 'roles' | 'userIds'>) {
    if (input.access === 'open') return [];
    const rows = [
      ...input.roles.map((subject) => ({ kind: 'role' as const, subject })),
      ...input.userIds.map((subject) => ({ kind: 'user' as const, subject })),
    ];
    // Four columns a row: 20 rows stay under D1's 100 variables.
    return Array.from({ length: Math.ceil(rows.length / 20) }, (_, page) =>
      this.ctx.db
        .insert(documentGrant)
        .values(
          rows
            .slice(page * 20, (page + 1) * 20)
            .map((row) => ({ id: generateId(), documentId, ...row })),
        ),
    );
  }

  /** O-316: a restriction names roles of this library and people who can already open it. */
  private async assertAccess(library: Library, input: AccessInput | CreateInput): Promise<void> {
    if (input.access === 'open') return;
    const offered = documentAccessRoles(library.project !== null);
    if (input.roles.some((role) => !offered.includes(role)))
      throw new ValidationError([{ path: 'roles', message: 'invalid' }]);
    if (input.userIds.length === 0) return;
    const members = await this.ctx.members(library);
    if (input.userIds.some((userId) => !members.has(userId)))
      throw new ValidationError([{ path: 'userIds', message: 'noAccess' }]);
  }

  private async requireCategory(library: Library, id: string): Promise<void> {
    if (!(await this.categories.requireActive(library.tenant.id, id)))
      throw new ValidationError([{ path: 'categoryId', message: 'invalid' }]);
  }

  private store(library: Library, file: File) {
    return this.ctx.files.store({
      companyId: library.tenant.id,
      category: 'document_file',
      uploadedBy: library.principal.userId,
      file,
      beforeWrite: this.ctx.storageCheck(library.tenant.id),
    });
  }

  private versionValues(
    documentId: string,
    number: number,
    file: Pick<FileRow, 'id' | 'fileName' | 'contentType' | 'sizeBytes' | 'checksum'>,
    library: Library,
  ): DocumentVersionRow {
    return {
      id: generateId(),
      companyId: library.tenant.id,
      documentId,
      number,
      fileId: file.id,
      fileName: file.fileName,
      contentType: file.contentType,
      sizeBytes: file.sizeBytes,
      checksum: file.checksum,
      note: null,
      reusedFrom: null,
      createdAt: this.ctx.now(),
      createdBy: library.principal.userId,
    };
  }

  async create(library: Library, input: CreateInput, file: File): Promise<DocumentDto> {
    const { viewer, tenant, project, principal } = library;
    if (!viewer.upload) throw new ForbiddenError();
    this.ctx.assertOpen(library);
    if (input.access === 'restricted' && !viewer.manage) throw new ForbiddenError();
    await this.requireCategory(library, input.categoryId);
    if (input.folderId) await this.folders.require(library, input.folderId, 'folderId');
    await this.assertAccess(library, input);
    const count = await this.ctx.db
      .select({ n: sql<number>`count(*)` })
      .from(document)
      .where(and(...this.inLibrary(library), isNull(document.deletedAt)))
      .get();
    if ((count?.n ?? 0) >= DOCUMENT_LIMITS.perLibrary) throw new DocumentLimitError();

    const stored = await this.store(library, file);
    const id = generateId();
    const first = this.versionValues(id, 1, stored.row, library);
    const now = this.ctx.now();
    const text = {
      title: input.title,
      ownNumber: input.ownNumber ?? null,
      description: input.description ?? null,
      tags: input.tags,
      expiresOn: input.expiresOn ?? null,
    };
    await withRecordNumber(
      project ? 'document.project_id, document.number' : 'document.company_id, document.number',
      async () => {
        const number = await this.ctx.peekNumber(library);
        const row: DocumentRow = {
          id,
          companyId: tenant.id,
          projectId: project?.id ?? null,
          number,
          ...text,
          ownNumberKey: text.ownNumber ? normalizeSearchText(text.ownNumber) : null,
          categoryId: input.categoryId,
          folderId: input.folderId ?? null,
          access: input.access,
          currentVersionId: first.id,
          searchKey: searchKeyOf(text, first.fileName),
          deletedAt: null,
          deletedBy: null,
          deleteReason: null,
          filesRemovedAt: null,
          version: 1,
          createdAt: now,
          createdBy: principal.userId,
          updatedAt: now,
          updatedBy: principal.userId,
        };
        await this.ctx.commit(
          stored.statement,
          this.ctx.claimNumber(library, number),
          this.ctx.db.insert(document).values(row),
          this.ctx.db.insert(documentVersion).values(first),
          ...this.grantRows(id, input),
          ...this.ctx.record(library, row, 'document.created', {
            newValue: {
              reference: documentReference(project?.code ?? null, number),
              ...text,
              categoryId: row.categoryId,
              folderId: row.folderId,
              access: row.access,
              ...(row.access === 'restricted'
                ? { roles: input.roles, userIds: input.userIds }
                : {}),
              fileName: first.fileName,
              checksum: first.checksum,
            },
            timeline: { action: 'document.created', expiresOn: text.expiresOn },
          }),
        );
      },
    );
    return this.detail(library, id);
  }

  async update(library: Library, id: string, input: UpdateInput): Promise<DocumentDto> {
    const { row } = await this.ctx.loadFor('update', library, id, input.version);
    const next = {
      title: input.title ?? row.title,
      ownNumber: input.ownNumber === undefined ? row.ownNumber : input.ownNumber,
      description: input.description === undefined ? row.description : input.description,
      tags: input.tags ?? row.tags,
      categoryId: input.categoryId ?? row.categoryId,
      folderId: input.folderId === undefined ? row.folderId : input.folderId,
      expiresOn: input.expiresOn === undefined ? row.expiresOn : input.expiresOn,
    };
    if (next.categoryId !== row.categoryId) await this.requireCategory(library, next.categoryId);
    if (next.folderId && next.folderId !== row.folderId)
      await this.folders.require(library, next.folderId, 'folderId');
    const fields = (Object.keys(next) as (keyof typeof next)[]).filter(
      (key) => JSON.stringify(next[key]) !== JSON.stringify(row[key]),
    );
    if (fields.length > 0) {
      const current = (await this.ctx.currentVersions([row])).get(row.id);
      await this.ctx.commit(
        this.ctx.guard(row),
        this.ctx.db
          .update(document)
          .set({
            ...next,
            ownNumberKey: next.ownNumber ? normalizeSearchText(next.ownNumber) : null,
            searchKey: searchKeyOf(next, current?.fileName ?? ''),
            ...this.touched(library, row),
          })
          .where(eq(document.id, id)),
        ...this.ctx.record(library, row, 'document.updated', {
          oldValue: Object.fromEntries(fields.map((key) => [key, row[key]])),
          newValue: Object.fromEntries(fields.map((key) => [key, next[key]])),
          ...(fields.includes('expiresOn')
            ? { timeline: { action: 'document.expiry_changed', expiresOn: next.expiresOn } }
            : {}),
        }),
      );
    }
    return this.detail(library, id);
  }

  private touched({ principal }: Library, row: DocumentRow) {
    return { version: row.version + 1, updatedAt: this.ctx.now(), updatedBy: principal.userId };
  }

  /** US-076 FR-4: up to 50 documents to one folder, all or none. */
  async move(library: Library, input: MoveInput): Promise<void> {
    if (!library.viewer.manage) throw new ForbiddenError();
    this.ctx.assertOpen(library);
    if (input.folderId) await this.folders.require(library, input.folderId, 'folderId');
    const rows = await this.ctx.db
      .select()
      .from(document)
      .where(and(...this.visible(library), inArray(document.id, jsonIds(input.documentIds))))
      .all();
    if (rows.length !== input.documentIds.length) throw new NotFoundError();
    const moving = rows.filter((row) => row.folderId !== input.folderId);
    if (moving.length === 0) return;
    await this.ctx.commit(
      ...moving.flatMap((row): Statement[] => [
        this.ctx.guard(row),
        this.ctx.db
          .update(document)
          .set({ folderId: input.folderId, ...this.touched(library, row) })
          .where(eq(document.id, row.id)),
        ...this.ctx.record(library, row, 'document.updated', {
          oldValue: { folderId: row.folderId },
          newValue: { folderId: input.folderId },
        }),
      ]),
    );
  }

  // ---- Versions (US-111) -----------------------------------------------------------------

  async addVersion(
    library: Library,
    id: string,
    input: VersionInput,
    file: File,
  ): Promise<DocumentDto> {
    const { row, facts } = await this.ctx.loadFor('update', library, id, input.version);
    const versions = await this.versionRows(id);
    this.assertRoom(versions);
    const current = versions.find((v) => v.id === row.currentVersionId);
    if (current?.sizeBytes === file.size) {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      const checksum = [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
      if (checksum === current.checksum) throw new DocumentSameFileError();
    }
    const stored = await this.store(library, file);
    const next = {
      ...this.versionValues(id, (versions[0]?.number ?? 0) + 1, stored.row, library),
      note: input.note,
    };
    await this.saveVersion(library, { row, facts }, versions, next, input.expiry, [
      stored.statement,
    ]);
    return this.detail(library, id);
  }

  /** "Use this version again": a new version that points at the same stored file. */
  async reuseVersion(library: Library, id: string, input: ReuseInput): Promise<DocumentDto> {
    const { row, facts } = await this.ctx.loadFor('update', library, id, input.version);
    const versions = await this.versionRows(id);
    this.assertRoom(versions);
    const source = versions.find((v) => v.id === input.reuse);
    if (!source) throw new NotFoundError();
    const current = versions.find((v) => v.id === row.currentVersionId);
    if (source.checksum === current?.checksum) throw new DocumentSameFileError();
    const next = {
      ...this.versionValues(
        id,
        (versions[0]?.number ?? 0) + 1,
        { ...source, id: source.fileId },
        library,
      ),
      note: input.note ?? null,
      reusedFrom: source.number,
    };
    await this.saveVersion(library, { row, facts }, versions, next, input.expiry, []);
    return this.detail(library, id);
  }

  private assertRoom(versions: readonly DocumentVersionRow[]): void {
    if (versions.length >= DOCUMENT_LIMITS.versionsMax) throw new DocumentVersionLimitError();
  }

  private async saveVersion(
    library: Library,
    { row, facts }: Pick<LoadedDocument, 'row' | 'facts'>,
    earlier: readonly DocumentVersionRow[],
    next: DocumentVersionRow,
    expiry: VersionInput['expiry'],
    before: Statement[],
  ): Promise<void> {
    const { tenant, project, principal } = library;
    const expiresOn =
      !expiry || expiry.mode === 'keep'
        ? row.expiresOn
        : expiry.mode === 'set'
          ? (expiry.on ?? null)
          : null;
    const moved = expiresOn !== row.expiresOn;
    const followers = await this.ctx.db
      .select({ userId: documentFollower.userId })
      .from(documentFollower)
      .where(eq(documentFollower.documentId, row.id))
      .all();
    const wanted = new Set([
      ...followers.map((f) => f.userId),
      ...earlier.map((v) => v.createdBy),
      ...(row.createdBy ? [row.createdBy] : []),
    ]);
    // T-41: only people who may still view the document now.
    const members = await this.ctx.members(library);
    const recipients = [...wanted].filter((userId) => {
      const viewer = members.get(userId);
      return viewer !== undefined && documentAccess(viewer, facts).view;
    });
    const reference = documentReference(project?.code ?? null, row.number);
    await this.ctx.commit(
      this.ctx.guard(row),
      ...before,
      this.ctx.db.insert(documentVersion).values(next),
      this.ctx.db
        .update(document)
        .set({
          currentVersionId: next.id,
          expiresOn,
          searchKey: searchKeyOf(row, next.fileName),
          ...this.touched(library, row),
        })
        .where(eq(document.id, row.id)),
      ...this.ctx.record(library, row, 'document.version_added', {
        ...(moved ? { oldValue: { expiresOn: row.expiresOn } } : {}),
        newValue: {
          number: next.number,
          note: next.note,
          reusedFrom: next.reusedFrom,
          fileName: next.fileName,
          checksum: next.checksum,
          ...(moved ? { expiresOn } : {}),
        },
        timeline: { action: 'document.version_added', version: next.number, expiresOn },
      }),
      ...this.ctx.notifications.entries({
        type: 'document.version_added',
        companyId: tenant.id,
        projectId: project?.id ?? null,
        entityType: 'document',
        entityId: row.id,
        actorUserId: principal.userId,
        params: {
          documentReference: reference,
          documentTitle: row.title,
          documentVersion: next.number,
          ...(project ? { projectCode: project.code } : {}),
        },
        recipients,
      }),
    );
  }

  async follow(library: Library, id: string, following: boolean): Promise<void> {
    await this.ctx.loadVisible(library, id);
    const { userId } = library.principal;
    if (following)
      await this.ctx.db
        .insert(documentFollower)
        .values({ documentId: id, userId, createdAt: this.ctx.now() })
        .onConflictDoNothing()
        .run();
    else
      await this.ctx.db
        .delete(documentFollower)
        .where(and(eq(documentFollower.documentId, id), eq(documentFollower.userId, userId)))
        .run();
  }

  // ---- Files (US-077, US-078) ------------------------------------------------------------

  /** Access is checked on every request; a download is recorded before the file is sent. */
  async open(
    library: Library,
    id: string,
    versionId: string,
    download: boolean,
  ): Promise<{ file: OpenedFile; version: DocumentVersionRow; name: string }> {
    const { row } = await this.ctx.loadVisible(library, id);
    const version = await this.ctx.db
      .select()
      .from(documentVersion)
      .where(and(eq(documentVersion.documentId, id), eq(documentVersion.id, versionId)))
      .get();
    if (!version) throw new NotFoundError();
    const file = await this.ctx.files.open(version.fileId, library.tenant.id);
    if (!file) throw new NotFoundError();
    try {
      if (download || (row.access === 'restricted' && !(await this.viewedLately(library, version))))
        await this.ctx.commit(
          ...this.ctx.record(library, row, download ? 'document.downloaded' : 'document.viewed', {
            newValue: {
              versionId: version.id,
              versionNumber: version.number,
              access: row.access,
            },
          }),
        );
    } catch (error) {
      void file.body.cancel();
      throw error;
    }
    return {
      file,
      version,
      name: documentDownloadName(
        documentReference(library.project?.code ?? null, row.number),
        row.title,
        version.number,
        version.fileName,
      ),
    };
  }

  /** US-077 FR-4: one entry per person, version and hour. */
  private async viewedLately(library: Library, version: DocumentVersionRow): Promise<boolean> {
    const views = await this.ctx.audit.listForEntity(
      library.tenant.id,
      { type: 'document', id: version.documentId },
      {
        action: 'document.viewed',
        since: ms(this.ctx.now()) - HOUR_MS,
        actorUserId: library.principal.userId,
        limit: 200,
      },
    );
    return views.some((view) => view.newValue.versionId === version.id);
  }

  async downloads(library: Library, id: string): Promise<DocumentDownloadDto[]> {
    const { access } = await this.ctx.loadVisible(library, id);
    if (!access.manage) throw new ForbiddenError();
    const entries = await this.ctx.audit.listForEntity(
      library.tenant.id,
      { type: 'document', id },
      {
        action: 'document.downloaded',
        since: ms(this.ctx.now()) - DOCUMENT_LIMITS.downloadsDays * DAY_MS,
        limit: DOWNLOADS_SHOWN,
      },
    );
    const person = await this.ctx.people(entries.map((entry) => entry.actorUserId));
    return entries.map((entry) => ({
      id: entry.id,
      person: person(entry.actorUserId),
      versionNumber:
        typeof entry.newValue.versionNumber === 'number' ? entry.newValue.versionNumber : null,
      at: entry.at,
    }));
  }

  // ---- Restriction (US-112) --------------------------------------------------------------

  /** Who can be chosen; also for a new document, before it exists. */
  async accessOptions(library: Library, id: string | null): Promise<DocumentAccessOptionsDto> {
    if (id) await this.ctx.loadVisible(library, id);
    if (!library.viewer.manage) throw new ForbiddenError();
    const members = await this.ctx.members(library);
    const person = await this.ctx.people([...members.keys()]);
    const people = [...members.values()]
      .flatMap((member) => {
        const found = person(member.userId);
        return found ? [{ ...found, manage: member.manage }] : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      roles: [...documentAccessRoles(library.project !== null)],
      people: people.map((p) => ({ id: p.id, name: p.name })),
      managers: people.filter((p) => p.manage).map((p) => p.name),
    };
  }

  async setAccess(library: Library, id: string, input: AccessInput): Promise<DocumentDto> {
    const { row, facts } = await this.ctx.loadFor('manage', library, id, input.version);
    // People who left stay on the list (US-112); only new names must be able to open the library.
    await this.assertAccess(library, {
      ...input,
      userIds: input.userIds.filter((userId) => !facts.userIds.includes(userId)),
    });
    const { access, roles, userIds } = input;
    const open = access === 'open';
    await this.ctx.commit(
      this.ctx.guard(row),
      this.ctx.db
        .update(document)
        .set({ access, ...this.touched(library, row) })
        .where(eq(document.id, id)),
      this.ctx.db.delete(documentGrant).where(eq(documentGrant.documentId, id)),
      ...this.grantRows(id, input),
      ...this.ctx.record(library, row, 'document.access_changed', {
        oldValue: { access: row.access, roles: facts.roles, userIds: facts.userIds },
        newValue: { access, roles: open ? [] : roles, userIds: open ? [] : userIds },
      }),
    );
    return this.detail(library, id);
  }

  // ---- Deletion and recovery (US-112) ----------------------------------------------------

  /** T-155: only the document is marked; its files stay active until the recovery period ends. */
  async remove(library: Library, id: string, input: DeleteInput): Promise<void> {
    const { row } = await this.ctx.loadFor('manage', library, id, input.version);
    const now = this.ctx.now();
    await this.ctx.commit(
      this.ctx.guard(row),
      this.ctx.db
        .update(document)
        .set({
          deletedAt: now,
          deletedBy: library.principal.userId,
          deleteReason: input.reason,
          ...this.touched(library, row),
        })
        .where(eq(document.id, id)),
      ...this.ctx.record(library, row, 'document.deleted', {
        newValue: {
          reference: documentReference(library.project?.code ?? null, row.number),
          title: row.title,
          reason: input.reason,
        },
        timeline: { action: 'document.deleted' },
      }),
    );
  }

  /** Deleted documents of both libraries, for `documents.restore`. */
  async deleted(tenant: TenantCompany, query: DeletedQuery): Promise<DeletedDocumentPageDto> {
    const where = and(eq(document.companyId, tenant.id), isNotNull(document.deletedAt));
    const [rows, total] = await Promise.all([
      this.ctx.db
        .select({
          row: document,
          versions: sql<number>`(select count(*) from document_version v where v.document_id = ${document}.id)`,
        })
        .from(document)
        .where(where)
        .orderBy(desc(document.deletedAt), desc(document.id))
        .limit(query.limit)
        .offset(query.offset)
        .all(),
      this.ctx.db.select({ n: sql<number>`count(*)` }).from(document).where(where).get(),
    ]);
    const projects = await new ProjectDirectory(this.ctx.db).getMany(tenant.id, [
      ...new Set(rows.flatMap(({ row }) => row.projectId ?? [])),
    ]);
    const person = await this.ctx.people(rows.map(({ row }) => row.deletedBy));
    const now = ms(this.ctx.now());
    return {
      total: total?.n ?? 0,
      items: rows.flatMap(({ row, versions }): DeletedDocumentDto[] => {
        if (!row.deletedAt) return [];
        const project = row.projectId ? projects.get(row.projectId) : undefined;
        const deletedAt = ms(row.deletedAt);
        const ended = row.filesRemovedAt !== null || now >= documentRecoveryEnds(deletedAt);
        return [
          {
            id: row.id,
            reference: documentReference(project?.code ?? null, row.number),
            title: row.title,
            projectId: row.projectId,
            projectCode: project?.code ?? null,
            projectName: project?.name ?? null,
            versions,
            deletedBy: person(row.deletedBy),
            deletedAt,
            reason: row.deleteReason ?? '',
            daysLeft: documentDaysLeft(deletedAt, now),
            filesRemoved: row.filesRemovedAt !== null,
            canRestore: !ended && project?.status !== 'archived',
          },
        ];
      }),
    };
  }

  async restore(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
  ): Promise<RestoredDocumentDto> {
    const row = await this.ctx.db
      .select()
      .from(document)
      .where(and(eq(document.companyId, tenant.id), eq(document.id, id)))
      .get();
    if (!row?.deletedAt) throw new NotFoundError();
    if (row.filesRemovedAt || ms(this.ctx.now()) >= documentRecoveryEnds(ms(row.deletedAt)))
      throw new DocumentRecoveryEndedError();
    const project = row.projectId
      ? ((await new ProjectDirectory(this.ctx.db).get(tenant.id, row.projectId)) ?? null)
      : null;
    if (project?.status === 'archived') throw new ProjectArchivedError();
    const [taken, folder, current] = await Promise.all([
      row.ownNumberKey
        ? this.ctx.db
            .select({ id: document.id })
            .from(document)
            .where(
              and(
                eq(document.companyId, tenant.id),
                row.projectId ? eq(document.projectId, row.projectId) : isNull(document.projectId),
                eq(document.ownNumberKey, row.ownNumberKey),
                isNull(document.deletedAt),
              ),
            )
            .get()
        : undefined,
      row.folderId
        ? this.ctx.db
            .select({ id: documentFolder.id })
            .from(documentFolder)
            .where(eq(documentFolder.id, row.folderId))
            .get()
        : undefined,
      this.ctx.currentVersions([row]),
    ]);
    const movedToTop = row.folderId !== null && !folder;
    const ownNumber = taken ? null : row.ownNumber;
    await this.ctx.commit(
      this.ctx.db
        .select({
          ok: sql<number>`case when ${document.version} = ${row.version} and ${document.deletedAt} is not null and ${document.filesRemovedAt} is null then 1 else json('document changed') end`,
        })
        .from(document)
        .where(eq(document.id, id)) as unknown as Statement,
      this.ctx.db
        .update(document)
        .set({
          deletedAt: null,
          deletedBy: null,
          deleteReason: null,
          ownNumber,
          ownNumberKey: taken ? null : row.ownNumberKey,
          folderId: movedToTop ? null : row.folderId,
          searchKey: searchKeyOf({ ...row, ownNumber }, current.get(id)?.fileName ?? ''),
          version: row.version + 1,
          updatedAt: this.ctx.now(),
          updatedBy: principal.userId,
        })
        .where(eq(document.id, id)),
      ...this.ctx.record(
        { tenant, principal, project },
        row,
        'document.restored',
        {
          oldValue: { deletedAt: ms(row.deletedAt), reason: row.deleteReason },
          newValue: { ownNumber, movedToTop },
          timeline: { action: 'document.restored' },
        },
      ),
    );
    return {
      id,
      href: documentHref(row.projectId, id),
      droppedOwnNumber: taken ? row.ownNumber : null,
      movedToTop,
    };
  }
}
