import {
  type ActivityAction,
  type DocumentAccessKind,
  documentReference,
  isCompanyWideRole,
  type PersonRefDto,
} from '@hse/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/app-error';
import type { RequestMeta } from '../../core/http/request-meta';
import type { Database } from '../../database/client';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import { ActivityService } from '../../platform/activity';
import { type AuditAction, AuditLogService } from '../../platform/audit-log';
import { CompanyNumbers } from '../../platform/company-counter';
import { FileStorageService } from '../../platform/file-storage';
import { NotificationService } from '../../platform/notification';
import { type PermissionResolver, ProjectAudience, userSummaries } from '../identity';
import { ProjectArchivedError, type ProjectRow, RecordNumbers } from '../project';
import { PlanLimitService, SubscriptionService } from '../subscription';
import {
  type DocumentAccess,
  documentAccess,
  type DocumentFacts,
  type DocumentViewer,
  viewerRights,
} from './document-access';
import { DocumentLockedError, DocumentNumberTakenError } from './document.errors';
import { document, documentGrant, type DocumentRow, documentVersion } from './document.schema';

export interface DocumentDeps {
  db: Database;
  meta: RequestMeta;
  clock: () => number;
  bucket: R2Bucket;
  resolver: PermissionResolver;
}

/** One library as one person sees it: the company library, or a project's documents. */
export interface Library {
  tenant: TenantCompany;
  project: ProjectRow | null;
  principal: Principal;
  viewer: DocumentViewer;
}

export interface LoadedDocument {
  row: DocumentRow;
  facts: DocumentFacts;
  access: DocumentAccess;
}

export function errorText(error: unknown): string {
  return String((error as { message?: unknown } | null)?.message ?? error);
}

/** Shared services and rules of one request (the EnvironmentContext pattern). */
export class DocumentContext {
  readonly audit: AuditLogService;
  readonly activity: ActivityService;
  readonly notifications: NotificationService;
  readonly audience: ProjectAudience;
  readonly files: FileStorageService;
  private readonly projectNumbers: RecordNumbers;
  private readonly companyNumbers: CompanyNumbers;

  constructor(readonly deps: DocumentDeps) {
    this.audit = new AuditLogService(deps.db, deps.meta, deps.clock);
    this.activity = new ActivityService(deps.db, deps.clock);
    this.notifications = new NotificationService(deps.db, deps.clock);
    this.audience = new ProjectAudience(deps.db, deps.clock);
    this.files = new FileStorageService(deps.db, deps.bucket, deps.clock);
    this.projectNumbers = new RecordNumbers(deps.db);
    this.companyNumbers = new CompanyNumbers(deps.db);
  }

  get db(): Database {
    return this.deps.db;
  }

  now(): Date {
    return new Date(this.deps.clock());
  }

  storageCheck(companyId: string): (sizeBytes: number) => Promise<void> {
    return async (sizeBytes) =>
      new PlanLimitService(new SubscriptionService(this.db, this.deps.clock)).assertCanAdd(
        companyId,
        'storage',
        await this.files.usedBytes(companyId),
        sizeBytes,
      );
  }

  // ---- The library -----------------------------------------------------------------------

  private async viewer(
    tenant: TenantCompany,
    project: ProjectRow | null,
    userId: string,
  ): Promise<DocumentViewer> {
    const { resolver } = this.deps;
    const company = await resolver.companyPermissions(userId, tenant.id);
    const granted = project
      ? await resolver.projectPermissions(userId, tenant.id, project.id)
      : company;
    const roles = (await resolver.activeRoles(userId)).filter(
      (row) =>
        row.companyId === tenant.id &&
        (project
          ? row.projectId === project.id ||
            (row.scopeLevel === 'company' && isCompanyWideRole(row.roleCode))
          : row.scopeLevel === 'company'),
    );
    return {
      userId,
      ...viewerRights(project !== null, granted),
      restore: company.has('documents.restore'),
      roles: [...new Set(roles.map((row) => row.roleCode))],
    };
  }

  /** The library, for a reader who may open it. */
  async library(
    tenant: TenantCompany,
    project: ProjectRow | null,
    principal: Principal,
  ): Promise<Library> {
    const viewer = await this.viewer(tenant, project, principal.userId);
    if (!viewer.view) throw new ForbiddenError();
    return { tenant, project, principal, viewer };
  }

  /** Everyone who may open the library, by user id (US-112, notifications of US-111). */
  async members({
    tenant,
    project,
  }: {
    tenant: Pick<Library['tenant'], 'id'>;
    project: { id: string } | null;
  }) {
    const [company, own] = await Promise.all([
      this.audience.companyRoles(tenant.id),
      project ? this.audience.projectRoles(tenant.id, project.id) : [],
    ]);
    const rows = project
      ? [...own, ...company.filter((row) => isCompanyWideRole(row.roleCode))]
      : company;
    const byUser = new Map<string, { roles: string[]; granted: Set<string> }>();
    for (const row of rows) {
      const entry = byUser.get(row.userId) ?? { roles: [], granted: new Set<string>() };
      entry.roles.push(row.roleCode);
      for (const code of await this.deps.resolver.roleGrants(tenant.id, row.roleCode))
        entry.granted.add(code);
      byUser.set(row.userId, entry);
    }
    const members = new Map<string, DocumentViewer>();
    for (const [userId, { roles, granted }] of byUser) {
      const rights = viewerRights(project !== null, granted);
      if (rights.view && (!project || granted.has('projects.view')))
        members.set(userId, { userId, ...rights, restore: false, roles });
    }
    return members;
  }

  assertOpen({ project }: Pick<Library, 'project'>): void {
    if (project?.status === 'archived') throw new ProjectArchivedError();
  }

  // ---- One document ----------------------------------------------------------------------

  async factsOf(row: DocumentRow): Promise<DocumentFacts> {
    const grants =
      row.access === 'restricted'
        ? await this.db
            .select()
            .from(documentGrant)
            .where(eq(documentGrant.documentId, row.id))
            .all()
        : [];
    return {
      access: row.access,
      createdBy: row.createdBy,
      deletedAt: row.deletedAt,
      roles: grants.filter((g) => g.kind === 'role').map((g) => g.subject),
      userIds: grants.filter((g) => g.kind === 'user').map((g) => g.subject),
    };
  }

  async load(library: Library, id: string): Promise<LoadedDocument> {
    const row = await this.db
      .select()
      .from(document)
      .where(and(eq(document.companyId, library.tenant.id), eq(document.id, id)))
      .get();
    if (!row || row.projectId !== (library.project?.id ?? null)) throw new NotFoundError();
    const facts = await this.factsOf(row);
    return { row, facts, access: documentAccess(library.viewer, facts) };
  }

  /** Anything the reader can't see is a 404, deleted documents included (PLT-43 FR-3). */
  async loadVisible(library: Library, id: string): Promise<LoadedDocument> {
    const loaded = await this.load(library, id);
    if (!loaded.access.view) throw new NotFoundError();
    return loaded;
  }

  /** The document for a change: the project's state, then the right, then the version. */
  async loadFor(
    need: 'view' | 'update' | 'manage',
    library: Library,
    id: string,
    version?: number,
  ): Promise<LoadedDocument> {
    const loaded = await this.load(library, id);
    if (loaded.row.deletedAt) {
      // Whoever could change it before learns that it is deleted; for others it doesn't exist.
      const before = documentAccess(library.viewer, { ...loaded.facts, deletedAt: null });
      if (before[need] && before.update) throw new DocumentLockedError();
      throw new NotFoundError();
    }
    if (!loaded.access.view) throw new NotFoundError();
    if (!loaded.access[need]) throw new ForbiddenError();
    this.assertOpen(library);
    if (version !== undefined && version !== loaded.row.version) throw changed();
    return loaded;
  }

  /** First in a batch: fails it when the document changed since it was read. */
  guard(row: DocumentRow): Statement {
    return this.db
      .select({
        ok: sql<number>`case when ${document.version} = ${row.version} and ${document.deletedAt} is null then 1 else json('document changed') end`,
      })
      .from(document)
      .where(eq(document.id, row.id)) as unknown as Statement;
  }

  /** Commits and turns failed guards and unique indexes into what the reader must know. */
  async commit(...statements: Statement[]): Promise<void> {
    try {
      await new UnitOfWork(this.db).add(...statements).commit();
    } catch (error) {
      const text = errorText(error);
      if (text.includes('own_number_key')) throw new DocumentNumberTakenError();
      if (text.includes('malformed JSON') || text.includes('document_version.number'))
        throw changed();
      throw error;
    }
  }

  // ---- Numbers ---------------------------------------------------------------------------

  peekNumber({ tenant, project }: Library): Promise<number> {
    return project
      ? this.projectNumbers.peek(project.id, 'document')
      : this.companyNumbers.peek(tenant.id, 'document');
  }

  claimNumber({ tenant, project }: Library, number: number): Statement {
    return project
      ? this.projectNumbers.claim(project.id, 'document', number)
      : this.companyNumbers.claim(tenant.id, 'document', number);
  }

  // ---- History ---------------------------------------------------------------------------

  /**
   * The audit entry, and the project's timeline entry when there is one. Restricted documents
   * never get a timeline entry (PLT-43); entries from before the restriction are hidden when the
   * timeline is read.
   */
  record(
    {
      project,
      principal,
      tenant,
    }: Pick<Library, 'principal' | 'tenant'> & {
      project: Pick<ProjectRow, 'id' | 'code'> | null;
    },
    row: Pick<DocumentRow, 'id' | 'number' | 'title'> & { access: DocumentAccessKind },
    action: AuditAction,
    details: {
      oldValue?: Record<string, unknown>;
      newValue?: Record<string, unknown>;
      timeline?: {
        action: Extract<ActivityAction, `document.${string}`>; version?: number;
        expiresOn?: string | null;
      };
    },
  ): Statement[] {
    const statements = [
      this.audit.entry({
        action,
        actorUserId: principal.userId,
        companyId: tenant.id,
        projectId: project?.id ?? null,
        entityType: 'document',
        entityId: row.id,
        oldValue: details.oldValue ?? null,
        newValue: details.newValue ?? null,
      }),
    ];
    if (project && details.timeline && row.access === 'open')
      statements.push(
        this.activity.entry({
          action: details.timeline.action,
          companyId: tenant.id,
          projectId: project.id,
          entityType: 'document',
          entityId: row.id,
          actorUserId: principal.userId,
          snapshot: {
            documentReference: documentReference(project.code, row.number),
            documentTitle: row.title,
            ...(details.timeline.version ? { documentVersion: details.timeline.version } : {}),
            ...(details.timeline.expiresOn
              ? { documentExpiresOn: details.timeline.expiresOn }
              : {}),
          },
        }),
      );
    return statements;
  }

  // ---- People ----------------------------------------------------------------------------

  async people(
    ids: readonly (string | null | undefined)[],
  ): Promise<(id: string | null | undefined) => PersonRefDto | null> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    // D1 allows 100 variables in one statement.
    const pages = await Promise.all(
      Array.from({ length: Math.ceil(unique.length / 90) }, (_, page) =>
        userSummaries(this.db, unique.slice(page * 90, (page + 1) * 90)),
      ),
    );
    return (id) => {
      const summary = id ? pages.find((found) => found.has(id))?.get(id) : undefined;
      return summary ? { id: summary.id, name: summary.fullName } : null;
    };
  }

  /** The current version of each document. */
  async currentVersions(rows: readonly DocumentRow[]) {
    if (rows.length === 0) return new Map<string, typeof documentVersion.$inferSelect>();
    const versions = await this.db
      .select()
      .from(documentVersion)
      .where(
        inArray(
          documentVersion.id,
          sql`(select value from json_each(${JSON.stringify(rows.map((r) => r.currentVersionId))}))`,
        ),
      )
      .all();
    return new Map(versions.map((version) => [version.documentId, version]));
  }
}

export function changed(): ConflictError {
  return new ConflictError('Someone else changed this document. Reload to see the latest version.');
}
