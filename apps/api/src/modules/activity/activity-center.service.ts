import {
  ACTIVITY_ACTIONS,
  ACTIVITY_GROUPS,
  type ActivityCenterEntryDto,
  type ActivityCenterOptionsDto,
  type ActivityCenterPageDto,
  type ActivityCenterQuery,
  type ActivityGroup,
  nextIsoDate,
  zonedDayStart,
  zonedIsoDate,
} from '@hse/shared';
import { and, asc, eq, isNull, or, type SQL, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import type { Database } from '../../database/client';
import {
  activityEntry,
  type ActivityEntryRow,
  ActivityService,
  parseActivityCursor,
  withAction,
} from '../../platform/activity';
import {
  acrossProjects,
  describeRecords,
  SEARCH_TYPE_OF,
  type SearchViewer,
} from '../../platform/search';
import { accessOverview, type PermissionResolver } from '../identity';
import { activityEntries, project, ProjectDirectory, visibleActions } from '../project';

const TIMELINE = 'projects.timeline.view';
/** T-190: drafts and personal history have no project either. Only these are for others. */
const COMPANY_ACTIONS = Object.entries(ACTIVITY_ACTIONS).flatMap(([action, group]) =>
  group === 'users' ? [action] : [],
);
const SEES_USERS = 'users.view';

export interface ActivityCenterDeps {
  db: Database;
  resolver: PermissionResolver;
  clock: () => number;
}

/** US-119: the timelines of all the reader's projects on one page. */
export class ActivityCenterService {
  constructor(private readonly deps: ActivityCenterDeps) {}

  private async viewer(tenant: TenantCompany, principal: Principal): Promise<SearchViewer> {
    return {
      ...(await accessOverview(this.deps.resolver, principal.userId, tenant.id)),
      today: zonedIsoDate(this.deps.clock(), tenant.timeZone),
    };
  }

  /** FR-1, FR-6: the timeline's own rule per set of roles, as one condition. Null = nothing. */
  private visible(viewer: SearchViewer, group: ActivityGroup | undefined): SQL | null {
    const ofProjects = acrossProjects(viewer, activityEntry.projectId, (granted) => {
      if (!granted.has(TIMELINE)) return false;
      const actions = visibleActions(group, granted);
      return actions.length > 0 && withAction(actions);
    });
    const ofCompany =
      viewer.company.has(SEES_USERS) && (!group || group === 'users')
        ? and(isNull(activityEntry.projectId), withAction(COMPANY_ACTIONS))
        : undefined;
    return (
      or(
        ofProjects ? and(sql`${activityEntry.projectId} is not null`, ofProjects) : undefined,
        ofCompany,
      ) ?? null
    );
  }

  async list(
    tenant: TenantCompany,
    principal: Principal,
    query: ActivityCenterQuery,
  ): Promise<ActivityCenterPageDto> {
    const viewer = await this.viewer(tenant, principal);
    const visible = this.visible(viewer, query.group);
    if (!visible) return { items: [], nextBefore: null };
    const { rows, next } = await new ActivityService(this.deps.db).listWhere(tenant.id, {
      visible: sql`(${visible} and ${
        query.project
          ? eq(activityEntry.projectId, query.project)
          : // FR-5: archived projects only when one is chosen.
            sql`(${activityEntry.projectId} is null or ${activityEntry.projectId} not in (
              select id from project where company_id = ${tenant.id} and status = 'archived'))`
      })`,
      actorUserId: query.person,
      from: query.from ? zonedDayStart(query.from, tenant.timeZone) : undefined,
      until: query.to ? zonedDayStart(nextIsoDate(query.to), tenant.timeZone) : undefined,
      before: parseActivityCursor(query.before),
      limit: query.limit,
    });
    return { nextBefore: next, items: await this.toItems(tenant, viewer, rows) };
  }

  private async toItems(
    tenant: TenantCompany,
    viewer: SearchViewer,
    rows: readonly ActivityEntryRow[],
  ): Promise<ActivityCenterEntryDto[]> {
    const { db } = this.deps;
    const types = [...new Set(rows.map((row) => row.entityType))];
    const [entries, projects, records] = await Promise.all([
      activityEntries(db, tenant.id, rows),
      new ProjectDirectory(db).getMany(tenant.id, [
        ...new Set(rows.flatMap((row) => row.projectId ?? [])),
      ]),
      describeRecords(
        db,
        viewer,
        types.flatMap((entityType) => {
          const type = SEARCH_TYPE_OF[entityType];
          const ids = rows.flatMap((row) => (row.entityType === entityType ? [row.entityId] : []));
          return type ? [{ type, ids: [...new Set(ids)] }] : [];
        }),
      ),
    ]);
    const hrefOf = (row: ActivityEntryRow): string | null => {
      if (row.entityType === 'project') return `/projects/${row.entityId}`;
      if (row.entityType === 'user' && !row.projectId) return `/settings/users/${row.entityId}`;
      const found = records.get(`${SEARCH_TYPE_OF[row.entityType] ?? ''}:${row.entityId}`);
      if (!found) return null;
      if (found.path.startsWith('/')) return found.path;
      return found.projectId ? `/projects/${found.projectId}/${found.path}` : null;
    };
    return rows.flatMap((row, index) => {
      const entry = entries[index];
      const its = row.projectId ? projects.get(row.projectId) : undefined;
      return entry
        ? [
            {
              ...entry,
              project: its ? { id: its.id, code: its.code, name: its.name } : null,
              record: `${row.entityType}:${row.entityId}`,
              actorId: row.actorUserId,
              href: hrefOf(row),
            },
          ]
        : [];
    });
  }

  /** What the filters offer. No group at all: the page and its links aren't for this person. */
  async options(tenant: TenantCompany, principal: Principal): Promise<ActivityCenterOptionsDto> {
    const viewer = await this.viewer(tenant, principal);
    const seen = acrossProjects(viewer, project.id, (granted) => granted.has(TIMELINE));
    const actions = new Set(
      viewer.groups.flatMap(({ granted }) =>
        granted.has(TIMELINE) ? visibleActions(undefined, granted) : [],
      ),
    );
    if (viewer.company.has(SEES_USERS)) COMPANY_ACTIONS.forEach((action) => actions.add(action));
    const groups = new Set([...actions].map((action) => ACTIVITY_ACTIONS[action as 'user.invited']));
    const projects = seen
      ? await this.deps.db
          .select({ id: project.id, code: project.code, name: project.name, status: project.status })
          .from(project)
          .where(and(eq(project.companyId, tenant.id), seen))
          .orderBy(asc(project.code))
          .all()
      : [];
    return {
      groups: ACTIVITY_GROUPS.filter((group) => (groups as Set<ActivityGroup>).has(group)),
      projects: projects.map(({ status, ...row }) => ({ ...row, archived: status === 'archived' })),
    };
  }
}
