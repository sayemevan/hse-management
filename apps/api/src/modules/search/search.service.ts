import {
  addIsoDays,
  parseRecordNumber,
  SEARCH_LIMITS,
  SEARCH_NUMBER_CODES,
  SEARCH_TYPES,
  type SearchDto,
  type SearchFilter,
  type SearchOptionsDto,
  type SearchQuery,
  type SearchResultDto,
  searchStatusesOf,
  type SearchType,
  zonedDayStart,
  zonedIsoDate,
} from '@hse/shared';
import { and, asc, eq, isNull, type SQL, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import type { Database } from '../../database/client';
import {
  inJson,
  missingFilter,
  runSearch,
  type SearchFilters,
  type SearchHit,
  type SearchInput,
  searchSourceOf,
  type SearchViewer,
} from '../../platform/search';
import { accessOverview, type PermissionResolver, user } from '../identity';
import { project } from '../project';
import { SearchUnavailableError } from './search.errors';

export interface SearchDeps {
  db: Database;
  resolver: PermissionResolver;
  clock: () => number;
  requestId?: string;
}

type ProjectFacts = Pick<typeof project.$inferSelect, 'id' | 'code' | 'name' | 'status'>;

/** US-079, US-080: one search over every module (PLT-44). */
export class SearchService {
  constructor(private readonly deps: SearchDeps) {}

  private async viewer(tenant: TenantCompany, principal: Principal): Promise<SearchViewer> {
    const overview = await accessOverview(this.deps.resolver, principal.userId, tenant.id);
    return { ...overview, today: zonedIsoDate(this.deps.clock(), tenant.timeZone) };
  }

  async search(
    tenant: TenantCompany,
    principal: Principal,
    query: SearchQuery,
  ): Promise<SearchDto> {
    const viewer = await this.viewer(tenant, principal);
    const single = query.type.length === 1 ? query.type[0] : undefined;
    const { state, status } = query;
    const used: SearchFilter[] = [
      ...(query.project.length > 0 ? (['project'] as const) : []),
      ...(state ? (['state'] as const) : []),
      ...(status.length > 0 ? (['status'] as const) : []),
      ...(query.from || query.to ? (['date'] as const) : []),
      ...(query.person ? (['person'] as const) : []),
    ];
    const filters: SearchFilters = {
      projectIds: query.project,
      statusesOf: (type) => {
        if (!state && status.length === 0) return undefined;
        const ofState = state ? searchStatusesOf(type, state) : null;
        if (status.length === 0) return ofState ?? undefined;
        return ofState ? status.filter((value) => ofState.includes(value)) : status;
      },
      ...(query.from
        ? {
            from: {
              day: query.from,
              instant: new Date(zonedDayStart(query.from, tenant.timeZone)),
            },
          }
        : {}),
      ...(query.to
        ? {
            to: {
              day: query.to,
              end: new Date(zonedDayStart(addIsoDays(query.to, 1), tenant.timeZone)),
            },
          }
        : {}),
      ...(query.person ? { person: query.person } : {}),
      used,
    };
    const leftOut: SearchDto['leftOut'] = [];
    const types = (query.type.length > 0 ? query.type : SEARCH_TYPES).filter((type) => {
      const missing = missingFilter(type, filters);
      if (!missing) return true;
      // Only what the reader could have found: the page explains it, it never reveals a module.
      if (searchSourceOf(type)?.visible(viewer)) leftOut.push({ type, filter: missing });
      return false;
    });

    const typed = parseRecordNumber(query.q);
    const typedProject = typed?.projectCode
      ? ((await this.projects(tenant.id, eq(project.code, typed.projectCode)))[0]?.id ?? null)
      : undefined;
    const size = single ? SEARCH_LIMITS.perPage : SEARCH_LIMITS.perGroup;
    const input: SearchInput = {
      viewer,
      text: query.q,
      number: typed && { code: typed.code, number: typed.number, projectId: typedProject },
      filters,
      limit: size + 1,
      offset: single ? query.offset : 0,
    };
    const { hits, unavailable } = await runSearch(this.deps.db, types, input, (type, error) => {
      // O-324: never the text that was searched for. A database error quotes its parameters.
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'search source failed',
          requestId: this.deps.requestId,
          type,
          error: error instanceof Error ? error.name : 'unknown',
        }),
      );
    });
    if (unavailable.length > 0 && hits.size === 0) throw new SearchUnavailableError();

    const ids = new Set<string>();
    for (const list of hits.values())
      for (const hit of list) {
        const id = hit.projectId ?? hit.result.projectId;
        if (id) ids.add(id);
      }
    const facts = new Map(
      ids.size > 0
        ? (await this.projects(tenant.id, inJson(project.id, [...ids]))).map((p) => [p.id, p])
        : [],
    );
    const found = types.flatMap((type) => {
      const list = hits.get(type) ?? [];
      return list.length > 0 ? [{ type, list }] : [];
    });
    // A group with the exact number comes first; the order of the types stays otherwise.
    const first = found.filter(({ list }) => list[0]?.exact);
    const groups = [...first, ...found.filter((group) => !first.includes(group))].map(
      ({ type, list }) => ({
        type,
        items: list.slice(0, size).map((hit) => toDto(hit, facts)),
        more: list.length > size,
      }),
    );
    const full = found.flatMap(({ list }) => list).find((hit) => hit.full);
    return { exact: full ? toDto(full, facts) : null, groups, unavailable, leftOut };
  }

  /** What the filters offer: only what the reader may see (US-080 FR-3). */
  async options(tenant: TenantCompany, principal: Principal): Promise<SearchOptionsDto> {
    const viewer = await this.viewer(tenant, principal);
    const all = viewer.groups.some((group) => group.projectIds === null);
    const ids = viewer.groups.flatMap((group) => group.projectIds ?? []);
    const [projects, people] = await Promise.all([
      all || ids.length > 0
        ? this.projects(tenant.id, all ? undefined : inJson(project.id, ids))
        : [],
      this.people(tenant.id, all ? null : ids),
    ]);
    return {
      types: SEARCH_TYPES.filter((type) => searchSourceOf(type)?.visible(viewer)),
      projects: projects.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        archived: row.status === 'archived',
      })),
      people,
    };
  }

  private projects(companyId: string, condition: SQL | undefined): Promise<ProjectFacts[]> {
    return this.deps.db
      .select({ id: project.id, code: project.code, name: project.name, status: project.status })
      .from(project)
      .where(and(eq(project.companyId, companyId), condition))
      .orderBy(asc(project.code))
      .all();
  }

  /** Users of the company, or those with a role on one of the reader's projects. */
  private people(
    companyId: string,
    projectIds: readonly string[] | null,
  ): Promise<{ id: string; name: string }[]> {
    return this.deps.db
      .select({ id: user.id, name: user.fullName })
      .from(user)
      .where(
        and(
          eq(user.companyId, companyId),
          isNull(user.deletedAt),
          projectIds
            ? sql`exists (select 1 from user_role r where r.user_id = ${user.id}
                and (r.project_id is null or ${inJson(sql.raw('r.project_id'), projectIds)}))`
            : undefined,
        ),
      )
      .orderBy(asc(user.fullName))
      .limit(1000)
      .all();
  }
}

function toDto(hit: SearchHit, facts: ReadonlyMap<string, ProjectFacts>): SearchResultDto {
  const { path, reference, title, detail, status, projectId: shown } = hit.result;
  const projectId = hit.projectId ?? shown ?? null;
  const its = projectId ? facts.get(projectId) : undefined;
  const code = SEARCH_NUMBER_CODES[hit.type as SearchType];
  const number =
    code && hit.number !== null ? `${code}-${String(hit.number).padStart(4, '0')}` : null;
  return {
    type: hit.type,
    id: hit.id,
    reference:
      typeof reference === 'function'
        ? reference(its?.code ?? '')
        : (reference ?? (number && its ? `${its.code}-${number}` : number)),
    title,
    detail,
    status: status ?? null,
    projectId,
    projectCode: its?.code ?? null,
    projectName: its?.name ?? null,
    projectArchived: its?.status === 'archived',
    ended: hit.ended,
    exact: hit.exact,
    href: path.startsWith('/') ? path : `/projects/${projectId ?? ''}/${path}`,
    updatedAt: hit.updatedAt,
  };
}
