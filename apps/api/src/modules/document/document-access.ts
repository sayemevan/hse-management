import type { DocumentAccessKind } from '@hse/shared';
import { type SQL, sql } from 'drizzle-orm';

import type { SearchViewer } from '../../platform/search';
import { document } from './document.schema';

/** What a person holds in one library: the company library or one project (O-326). */
export interface DocumentViewer {
  userId: string;
  /** `.view`, or `.manage`, which includes it. */
  view: boolean;
  upload: boolean;
  manage: boolean;
  /** `documents.restore`: deleted documents of both libraries. */
  restore: boolean;
  /** Role codes that count here: company roles, or roles on the project (O-316). */
  roles: readonly string[];
}

export interface DocumentAccess {
  view: boolean;
  update: boolean;
  manage: boolean;
  restore: boolean;
}

export interface DocumentFacts {
  access: DocumentAccessKind;
  createdBy: string | null;
  deletedAt: Date | null;
  /** Of a restricted document. */
  roles: readonly string[];
  userIds: readonly string[];
}

/** T-154: the one rule. `visibleCondition` is the same rule in SQL; a test compares the two. */
export function documentAccess(viewer: DocumentViewer, facts: DocumentFacts): DocumentAccess {
  if (facts.deletedAt)
    return { view: false, update: false, manage: false, restore: viewer.restore };
  const creator = facts.createdBy === viewer.userId;
  const listed =
    facts.access === 'open' ||
    creator ||
    facts.userIds.includes(viewer.userId) ||
    facts.roles.some((role) => viewer.roles.includes(role));
  const view = viewer.view && (viewer.manage || listed);
  return {
    view,
    update: view && (viewer.manage || (viewer.upload && creator)),
    manage: viewer.manage,
    restore: false,
  };
}

/** The rights a set of permissions gives in a company library or a project. */
export function viewerRights(
  inProject: boolean,
  granted: ReadonlySet<string>,
): Pick<DocumentViewer, 'view' | 'upload' | 'manage'> {
  const manage = granted.has(inProject ? 'projects.documents.manage' : 'documents.manage');
  return {
    manage,
    view: manage || granted.has(inProject ? 'projects.documents.view' : 'documents.view'),
    upload: manage || (inProject && granted.has('projects.documents.upload')),
  };
}

/** One person's place in the libraries of a company, for `visibleCondition`. */
export interface DocumentReach {
  userId: string;
  /** `projectId`: '' = the company library, '*' = every project (company-wide roles, O-45). */
  scopes: { projectId: string; manage: boolean; roles: readonly string[] }[];
}

export function reachOfViewer(viewer: DocumentViewer, projectId: string | null): DocumentReach {
  return {
    userId: viewer.userId,
    scopes: viewer.view
      ? [{ projectId: projectId ?? '', manage: viewer.manage, roles: viewer.roles }]
      : [],
  };
}

/** Every library of the company the person may open: notifications and global search. */
export function documentReach(
  overview: Pick<SearchViewer, 'userId' | 'company' | 'companyRoles' | 'groups'>,
): DocumentReach {
  const company = viewerRights(false, overview.company);
  const scopes: DocumentReach['scopes'] = company.view
    ? [{ projectId: '', manage: company.manage, roles: overview.companyRoles }]
    : [];
  for (const group of overview.groups) {
    const { view, manage } = viewerRights(true, group.granted);
    if (!view) continue;
    for (const projectId of group.projectIds ?? ['*'])
      scopes.push({ projectId, manage, roles: group.roles });
  }
  return { userId: overview.userId, scopes };
}

/**
 * T-154 in SQL: the documents that aren't deleted and that the person may view. Two bound
 * parameters however many projects there are (D1 allows 100).
 */
export function visibleCondition(reach: DocumentReach): SQL {
  const scopes = JSON.stringify(
    reach.scopes.map((scope) => ({
      p: scope.projectId,
      m: scope.manage ? 1 : 0,
      r: `,${scope.roles.join(',')},`,
    })),
  );
  return sql`(${document.deletedAt} is null and exists (
    select 1 from json_each(${scopes}) s
    where (json_extract(s.value, '$.p') = coalesce(${document.projectId}, '')
        or (json_extract(s.value, '$.p') = '*' and ${document.projectId} is not null))
      and (json_extract(s.value, '$.m') = 1
        or ${document.access} = 'open'
        or ${document.createdBy} = ${reach.userId}
        or exists (
          select 1 from document_access g
          where g.document_id = ${document}.id
            and ((g.kind = 'user' and g.subject = ${reach.userId})
              or (g.kind = 'role' and instr(json_extract(s.value, '$.r'), ',' || g.subject || ',') > 0))
        ))
  ))`;
}
