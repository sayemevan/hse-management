import { and, eq, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { Database } from '../../database/client';
import { accessOverview, type PermissionResolver } from '../identity';
import { documentReach, visibleCondition } from './document-access';
import { documentHref } from './document.service';
import { document } from './document.schema';

/** What other modules may know about documents (T-35, PLT-43). */
export class DocumentDirectory {
  constructor(
    private readonly db: Database,
    private readonly resolver: PermissionResolver,
  ) {}

  /** Where a notification opens, if the reader may view the document now (T-41, T-154). */
  async viewableRoute(principal: Principal, companyId: string, id: string): Promise<string | null> {
    const reach = documentReach(
      await accessOverview(this.resolver, principal.userId, companyId),
    );
    const row = await this.db
      .select({ id: document.id, projectId: document.projectId })
      .from(document)
      .where(and(eq(document.companyId, companyId), eq(document.id, id), visibleCondition(reach)))
      .get();
    return row ? documentHref(row.projectId, row.id) : null;
  }

  /** The page of a library this person may open, or null (US-074). */
  async libraryRoute(
    principal: Principal,
    companyId: string,
    projectId: string | null,
  ): Promise<string | null> {
    const { scopes } = documentReach(
      await accessOverview(this.resolver, principal.userId, companyId),
    );
    const opens = scopes.some(({ projectId: scope }) =>
      projectId ? scope === projectId || scope === '*' : scope === '',
    );
    if (!opens) return null;
    return projectId ? `/projects/${projectId}/documents` : '/documents';
  }

  /** The documents of a project that this person sees. */
  async countForProject(userId: string, companyId: string, projectId: string): Promise<number> {
    const reach = documentReach(await accessOverview(this.resolver, userId, companyId));
    const row = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(document)
      .where(
        and(
          eq(document.companyId, companyId),
          eq(document.projectId, projectId),
          visibleCondition(reach),
        ),
      )
      .get();
    return row?.n ?? 0;
  }
}
