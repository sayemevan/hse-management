import {
  type createFolderRequestSchema,
  DOCUMENT_LIMITS,
  type DocumentFolderDto,
  generateId,
  normalizeSearchText,
  type updateFolderRequestSchema,
} from '@hse/shared';
import { and, asc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';

import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../core/errors/app-error';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import type { AuditAction } from '../../platform/audit-log';
import { reachOfViewer, visibleCondition } from './document-access';
import { type DocumentContext, errorText, type Library } from './document-context';
import { DocumentFolderLimitError, DocumentFolderNotEmptyError } from './document.errors';
import { document, documentFolder, type DocumentFolderRow } from './document.schema';

type CreateInput = z.output<typeof createFolderRequestSchema>;
type UpdateInput = z.output<typeof updateFolderRequestSchema>;

const GUARD = 'malformed JSON';

/** US-076 (O-312): the folders of one library, up to three levels. */
export class DocumentFolderService {
  constructor(private readonly ctx: DocumentContext) {}

  rows({ tenant, project }: Pick<Library, 'tenant' | 'project'>): Promise<DocumentFolderRow[]> {
    return this.ctx.db
      .select()
      .from(documentFolder)
      .where(
        and(
          eq(documentFolder.companyId, tenant.id),
          project ? eq(documentFolder.projectId, project.id) : isNull(documentFolder.projectId),
        ),
      )
      .orderBy(asc(documentFolder.nameKey))
      .all();
  }

  /** Every folder with the number of documents the reader sees in it. */
  async list(library: Library): Promise<DocumentFolderDto[]> {
    const [rows, counts] = await Promise.all([
      this.rows(library),
      this.ctx.db
        .select({ id: document.folderId, n: sql<number>`count(*)` })
        .from(document)
        .where(
          and(
            eq(document.companyId, library.tenant.id),
            library.project
              ? eq(document.projectId, library.project.id)
              : isNull(document.projectId),
            isNotNull(document.folderId),
            visibleCondition(reachOfViewer(library.viewer, library.project?.id ?? null)),
          ),
        )
        .groupBy(document.folderId)
        .all(),
    ]);
    const byId = new Map(counts.map((row) => [row.id, row.n]));
    return rows.map((row) => ({
      id: row.id,
      parentId: row.parentId,
      name: row.name,
      documents: byId.get(row.id) ?? 0,
    }));
  }

  /** The folder a document is put in: one of the same library. */
  async require(library: Library, id: string, path: string): Promise<DocumentFolderRow> {
    const row = (await this.rows(library)).find((folder) => folder.id === id);
    if (!row) throw new ValidationError([{ path, message: 'invalid' }]);
    return row;
  }

  private assertManager(library: Library): void {
    if (!library.viewer.manage) throw new ForbiddenError();
    this.ctx.assertOpen(library);
  }

  private audit(
    { tenant, project, principal }: Library,
    action: AuditAction,
    id: string,
    oldValue: Record<string, unknown> | null,
    newValue: Record<string, unknown> | null,
  ): Statement {
    return this.ctx.audit.entry({
      action,
      actorUserId: principal.userId,
      companyId: tenant.id,
      projectId: project?.id ?? null,
      entityType: 'document_folder',
      entityId: id,
      oldValue,
      newValue,
    });
  }

  private async commit(...statements: Statement[]): Promise<void> {
    try {
      await new UnitOfWork(this.ctx.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (text.includes('UNIQUE'))
        throw new ConflictError('This folder name is already used here.', {
          details: [{ path: 'name', message: 'taken' }],
        });
      if (text.includes(GUARD)) throw new DocumentFolderNotEmptyError();
      throw error;
    }
  }

  async create(library: Library, input: CreateInput): Promise<DocumentFolderDto> {
    this.assertManager(library);
    const rows = await this.rows(library);
    const parentId = input.parentId ?? null;
    if (parentId && !rows.some((row) => row.id === parentId))
      throw new ValidationError([{ path: 'parentId', message: 'invalid' }]);
    if (
      rows.length >= DOCUMENT_LIMITS.foldersMax ||
      depthOf(rows, parentId) + 1 > DOCUMENT_LIMITS.folderDepth
    )
      throw new DocumentFolderLimitError();
    const now = this.ctx.now();
    const id = generateId();
    await this.commit(
      this.ctx.db.insert(documentFolder).values({
        id,
        companyId: library.tenant.id,
        projectId: library.project?.id ?? null,
        parentId,
        parentKey: parentKeyOf(library, parentId),
        name: input.name,
        nameKey: normalizeSearchText(input.name),
        createdAt: now,
        createdBy: library.principal.userId,
        updatedAt: now,
        updatedBy: library.principal.userId,
      }),
      this.audit(library, 'document_folder.created', id, null, { name: input.name, parentId }),
    );
    return { id, parentId, name: input.name, documents: 0 };
  }

  async update(library: Library, id: string, input: UpdateInput): Promise<DocumentFolderDto> {
    this.assertManager(library);
    const rows = await this.rows(library);
    const row = rows.find((folder) => folder.id === id);
    if (!row) throw new NotFoundError();
    const name = input.name ?? row.name;
    const parentId = input.parentId === undefined ? row.parentId : input.parentId;
    const moved = parentId !== row.parentId;
    if (moved && parentId) {
      if (!rows.some((folder) => folder.id === parentId))
        throw new ValidationError([{ path: 'parentId', message: 'invalid' }]);
      if (pathOf(rows, parentId).some((folder) => folder.id === id))
        throw new ValidationError([{ path: 'parentId', message: 'loop' }]);
    }
    if (moved && depthOf(rows, parentId) + heightOf(rows, id) > DOCUMENT_LIMITS.folderDepth)
      throw new DocumentFolderLimitError();
    const statements: Statement[] = [];
    if (name !== row.name)
      statements.push(
        this.audit(library, 'document_folder.renamed', id, { name: row.name }, { name }),
      );
    if (moved)
      statements.push(
        this.audit(
          library,
          'document_folder.moved',
          id,
          { parentId: row.parentId },
          { parentId },
        ),
      );
    if (statements.length > 0)
      await this.commit(
        this.ctx.db
          .update(documentFolder)
          .set({
            name,
            nameKey: normalizeSearchText(name),
            parentId,
            parentKey: parentKeyOf(library, parentId),
            updatedAt: this.ctx.now(),
            updatedBy: library.principal.userId,
          })
          .where(eq(documentFolder.id, id)),
        ...statements,
      );
    const found = (await this.list(library)).find((folder) => folder.id === id);
    if (!found) throw new NotFoundError();
    return found;
  }

  /** Only an empty folder; deleted documents don't count (they return to the top level). */
  async remove(library: Library, id: string): Promise<void> {
    this.assertManager(library);
    const row = (await this.rows(library)).find((folder) => folder.id === id);
    if (!row) throw new NotFoundError();
    await this.commit(
      this.ctx.db
        .select({
          ok: sql<number>`case when exists (select 1 from document d where d.folder_id = ${id} and d.deleted_at is null) or exists (select 1 from document_folder f where f.parent_id = ${id}) then json('folder in use') else 1 end`,
        })
        .from(documentFolder)
        .where(eq(documentFolder.id, id)) as unknown as Statement,
      this.ctx.db.delete(documentFolder).where(eq(documentFolder.id, id)),
      this.audit(
        library,
        'document_folder.deleted',
        id,
        { name: row.name, parentId: row.parentId },
        null,
      ),
    );
  }
}

function parentKeyOf({ tenant, project }: Library, parentId: string | null): string {
  return parentId ?? project?.id ?? tenant.id;
}

/** From the top level to the folder itself. */
export function pathOf(rows: readonly DocumentFolderRow[], id: string | null): DocumentFolderRow[] {
  const path: DocumentFolderRow[] = [];
  let next = id;
  while (next) {
    const row = rows.find((folder) => folder.id === next);
    if (!row || path.includes(row)) break;
    path.unshift(row);
    next = row.parentId;
  }
  return path;
}

function depthOf(rows: readonly DocumentFolderRow[], id: string | null): number {
  return pathOf(rows, id).length;
}

/** Levels of a folder with everything inside it: 1 = no folder inside. */
function heightOf(rows: readonly DocumentFolderRow[], id: string): number {
  const inside = rows.filter((folder) => folder.parentId === id);
  return 1 + Math.max(0, ...inside.map((folder) => heightOf(rows, folder.id)));
}
