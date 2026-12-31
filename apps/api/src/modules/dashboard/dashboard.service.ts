import {
  type ActionsByMonthDto,
  ATTENTION_FIGURES,
  type CompanyDashboardDto,
  type CompanyDashboardQuery,
  DASHBOARD_FIGURES,
  DASHBOARD_ITEM_KINDS,
  DASHBOARD_ITEM_LISTS,
  DASHBOARD_LIMITS,
  type DashboardFigure,
  type DashboardItemDto,
  type DashboardModule,
  type DashboardTileDto,
  type EventsByMonthDto,
  figureHref,
  type MyDashboardDto,
  NOW_FIGURES,
  OVERVIEW_FIGURES,
  OVERVIEW_URGENT_FIGURES,
  type ProjectDashboardDto,
  SAFETY_EVENT_FAMILIES,
  TODAY_FIGURES,
  type UpcomingLineDto,
  zonedIsoDate,
} from '@hse/shared';
import { and, asc, eq, inArray, ne } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import type { Database } from '../../database/client';
import {
  type Ask,
  ask,
  type DashboardInput,
  dashboardSourceOf,
  dashboardSources,
  type MonthlyCounts,
  type MonthRange,
  monthRange,
  runDashboard,
  type UpcomingHit,
  type Waiting,
} from '../../platform/dashboard';
import { acrossProjects, type SearchViewer } from '../../platform/search';
import { accessOverview, type PermissionResolver } from '../identity';
import { project, type ProjectRow, projectTimeline } from '../project';

export interface DashboardDeps {
  db: Database;
  resolver: PermissionResolver;
  clock: () => number;
  requestId?: string;
}

type ProjectFacts = Pick<ProjectRow, 'id' | 'code' | 'name' | 'status'>;

/** The figures of all projects; null = not this reader's, or not readable now. */
type Figures = (projectId: string, figure: DashboardFigure) => number | null;

const DAY = 86_400_000;
/** Most urgent first: overdue, then permits that wait, then due today, then the rest (US-064). */
function rankOf(item: DashboardItemDto): number {
  if (item.daysOverdue !== null && item.daysOverdue > 0) return 0;
  if (item.kind === 'permit_sign') return 1;
  return item.daysOverdue === 0 ? 2 : 3;
}

function isFigureOf(module: DashboardModule, figures: readonly DashboardFigure[]): boolean {
  return figures.some((figure) => DASHBOARD_FIGURES[figure].module === module);
}

/** US-064, US-065: the dashboards. Every number comes from the module's own source (T-171). */
export class DashboardService {
  constructor(private readonly deps: DashboardDeps) {}

  private async input(
    tenant: TenantCompany,
    principal: Principal,
    chosen: (viewer: SearchViewer) => Promise<ProjectFacts[]>,
  ): Promise<{ input: DashboardInput; projects: ProjectFacts[] }> {
    const now = this.deps.clock();
    const today = zonedIsoDate(now, tenant.timeZone);
    const viewer = {
      ...(await accessOverview(this.deps.resolver, principal.userId, tenant.id)),
      today,
    };
    const projects = await chosen(viewer);
    return {
      projects,
      input: {
        db: this.deps.db,
        viewer,
        projectIds: projects.map((row) => row.id),
        now,
        today,
        timeZone: tenant.timeZone,
      },
    };
  }

  /** The projects this reader may view, never archived ones (PLT-46 FR-6). */
  private viewable(viewer: SearchViewer, statuses?: CompanyDashboardQuery['status']): Promise<ProjectFacts[]> {
    const visible = acrossProjects(viewer, project.id, (granted) => granted.has('projects.view'));
    if (!visible) return Promise.resolve([]);
    return this.deps.db
      .select({ id: project.id, code: project.code, name: project.name, status: project.status })
      .from(project)
      .where(
        and(
          eq(project.companyId, viewer.companyId),
          statuses ? inArray(project.status, statuses) : ne(project.status, 'archived'),
          visible,
        ),
      )
      .orderBy(asc(project.code))
      .all();
  }

  private run(asks: readonly Ask[]): Promise<DashboardModule[]> {
    return runDashboard(this.deps.db, asks, (module, error) => {
      this.failed(module, error);
    });
  }

  private failed(module: DashboardModule, error: unknown): void {
    // Never the parameters: a database error quotes them.
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'dashboard source failed',
        requestId: this.deps.requestId,
        module,
        error: error instanceof Error ? error.name : 'unknown',
      }),
    );
  }

  /** Asks for figures and gives a reader that knows "not yours" from zero. */
  private figures(
    input: DashboardInput,
    wanted: readonly DashboardFigure[],
  ): { asks: Ask[]; figures: Figures } {
    const read = new Map<DashboardModule, Map<string, Partial<Record<DashboardFigure, number>>>>();
    const asks = dashboardSources()
      .filter(({ module }) => isFigureOf(module, wanted))
      .map((source) =>
        ask(
          source.module,
          () => source.figures?.(input) ?? null,
          (rows) => read.set(source.module, new Map(rows.map((row) => [row.projectId, row.values]))),
        ),
      );
    return {
      asks,
      figures: (projectId, figure) => {
        const { module } = DASHBOARD_FIGURES[figure];
        const permission = dashboardSourceOf(module)?.permission;
        const rows = read.get(module);
        if (!rows || !permission || !holds(input.viewer, projectId, permission)) return null;
        // A project without any record of the module has no row.
        return rows.get(projectId)?.[figure] ?? 0;
      },
    };
  }

  private monthly(
    input: DashboardInput,
    module: DashboardModule,
    months: number,
    use: (counts: MonthlyCounts, range: MonthRange) => void,
  ): Ask {
    const range = monthRange(input.today, months, input.timeZone);
    return ask(
      module,
      () => dashboardSourceOf(module)?.monthly?.(input, range) ?? null,
      (counts) => {
        use(counts, range);
      },
    );
  }

  /** US-064: Needs you now, and Today in my projects. */
  async mine(tenant: TenantCompany, principal: Principal): Promise<MyDashboardDto> {
    const { input, projects } = await this.input(tenant, principal, (viewer) => this.viewable(viewer));
    const waiting: Waiting[] = [];
    const { asks, figures } = this.figures(input, TODAY_FIGURES);
    // Built inside `ask`, so a source that throws is named and the others still answer.
    for (const source of dashboardSources()) {
      const count = this.partsOf(source.module, () => source.waiting?.(input) ?? []);
      asks.push(...count.map((build) => ask(source.module, build, (value: Waiting) => waiting.push(value))));
    }
    const unavailable = await this.run(asks);

    const facts = new Map(projects.map((row) => [row.id, row]));
    const items = waiting
      .flatMap(({ kind, items: found }) =>
        found.flatMap((hit): DashboardItemDto[] => {
          const its = facts.get(hit.projectId);
          if (!its) return [];
          return [
            {
              kind,
              id: hit.id,
              reference: hit.reference(its.code),
              title: hit.title,
              projectId: its.id,
              projectCode: its.code,
              projectName: its.name,
              daysOverdue: hit.dueOn ? daysBetween(hit.dueOn, input.today) : null,
              at: hit.at,
              href: `/projects/${its.id}/${hit.path}`,
            },
          ];
        }),
      )
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          rankOf(a.item) - rankOf(b.item) ||
          (b.item.daysOverdue ?? 0) - (a.item.daysOverdue ?? 0) ||
          DASHBOARD_ITEM_KINDS.indexOf(a.item.kind) - DASHBOARD_ITEM_KINDS.indexOf(b.item.kind) ||
          a.index - b.index,
      )
      .slice(0, DASHBOARD_LIMITS.items)
      .map(({ item }) => item);
    const more = DASHBOARD_ITEM_KINDS.flatMap((kind) => {
      const total = waiting.find((entry) => entry.kind === kind)?.total ?? 0;
      const shown = items.filter((item) => item.kind === kind).length;
      return total > shown ? [{ kind, total, href: DASHBOARD_ITEM_LISTS[kind] }] : [];
    });

    const only = projects.length === 1 ? projects[0] : undefined;
    const overview = input.viewer.company.has('dashboard.company.view');
    const tiles = TODAY_FIGURES.flatMap((figure): DashboardTileDto[] => {
      const value = total(projects.map((row) => figures(row.id, figure)));
      if (value === null) return [];
      const href = only
        ? figureHref(only.id, figure)
        : overview
          ? '/overview?status=all'
          : '#my-projects';
      return [tileOf(figure, value, href)];
    });
    return {
      items,
      more,
      today: {
        projectCount: projects.length,
        tiles,
        projects:
          only || overview || tiles.length === 0
            ? []
            : projects.map(({ id, code, name }) => ({
                id,
                code,
                name,
                values: valuesOf(TODAY_FIGURES, (figure) => figures(id, figure)),
              })),
      },
      generatedAt: input.now,
      unavailable,
    };
  }

  /** The parts of a source, or one that repeats its error inside the engine. */
  private partsOf<T>(module: DashboardModule, parts: () => (T | null)[]): (() => T | null)[] {
    try {
      return parts().map((part) => () => part);
    } catch (error) {
      return [
        () => {
          throw error instanceof Error ? error : new Error(module);
        },
      ];
    }
  }

  /** US-064: the projects side by side. */
  async company(
    tenant: TenantCompany,
    principal: Principal,
    query: CompanyDashboardQuery,
  ): Promise<CompanyDashboardDto> {
    const { input, projects } = await this.input(tenant, principal, (viewer) =>
      this.viewable(viewer, query.status),
    );
    const { asks, figures } = this.figures(input, OVERVIEW_FIGURES);
    let eventsByMonth: EventsByMonthDto | null = null;
    asks.push(
      this.monthly(input, 'safety_events', DASHBOARD_LIMITS.eventMonths, (counts, range) => {
        eventsByMonth = eventSeries(counts, range);
      }),
    );
    const unavailable = await this.run(asks);
    const rows = projects.map((row) => ({
      ...row,
      values: valuesOf(OVERVIEW_FIGURES, (figure) => figures(row.id, figure)),
    }));
    if (query.sort === 'urgent') {
      const urgent = new Map(
        rows.map((row) => [
          row.id,
          OVERVIEW_URGENT_FIGURES.reduce((sum, figure) => sum + (row.values[figure] ?? 0), 0),
        ]),
      );
      // Equal ones stay in the order of their codes.
      rows.sort((a, b) => (urgent.get(b.id) ?? 0) - (urgent.get(a.id) ?? 0));
    } else {
      rows.sort((a, b) => a.name.localeCompare(b.name));
    }
    const withActions = rows.filter((row) => row.values.overdue_actions !== null);
    return {
      allProjects: input.viewer.groups.some(
        (group) => group.projectIds === null && group.granted.has('projects.view'),
      ),
      totals: valuesOf(OVERVIEW_FIGURES, (figure) => total(rows.map((row) => row.values[figure]))),
      projects: rows,
      charts: {
        eventsByMonth,
        overdueActions:
          withActions.length === 0
            ? null
            : withActions
                .map((row) => ({
                  projectId: row.id,
                  code: row.code,
                  value: row.values.overdue_actions ?? 0,
                }))
                .filter((row) => row.value > 0)
                .sort((a, b) => b.value - a.value)
                .slice(0, DASHBOARD_LIMITS.chartProjects),
      },
      generatedAt: input.now,
      unavailable,
    };
  }

  /** US-065. */
  async project(
    tenant: TenantCompany,
    principal: Principal,
    row: ProjectRow,
  ): Promise<ProjectDashboardDto> {
    const { input } = await this.input(tenant, principal, () => Promise.resolve([row]));
    if (row.status === 'archived')
      return {
        archived: true,
        attention: [],
        now: [],
        upcoming: [],
        charts: { eventsByMonth: null, actionsByMonth: null },
        activity: null,
        generatedAt: input.now,
        unavailable: [],
      };
    const { asks, figures } = this.figures(input, [...ATTENTION_FIGURES, ...NOW_FIGURES]);
    const upcoming: UpcomingHit[] = [];
    let eventsByMonth: EventsByMonthDto | null = null;
    let actionsByMonth: ActionsByMonthDto | null = null;
    for (const source of dashboardSources())
      asks.push(
        ...this.partsOf(source.module, () => source.upcoming?.(input) ?? []).map((build) =>
          ask(source.module, build, (hits: UpcomingHit[]) => upcoming.push(...hits)),
        ),
      );
    asks.push(
      this.monthly(input, 'safety_events', DASHBOARD_LIMITS.eventMonths, (counts, range) => {
        eventsByMonth = eventSeries(counts, range);
      }),
      this.monthly(input, 'actions', DASHBOARD_LIMITS.actionMonths, (counts, range) => {
        actionsByMonth = {
          months: range.months,
          series: (['raised', 'closed'] as const).map((key) => ({ key, values: counts[key] ?? [] })),
        };
      }),
    );
    const granted = await this.deps.resolver.projectPermissions(principal.userId, tenant.id, row.id);
    const [unavailable, activity] = await Promise.all([
      this.run(asks),
      granted.has('projects.timeline.view')
        ? projectTimeline(this.deps.db, tenant.id, row.id, granted, {
            limit: DASHBOARD_LIMITS.activity,
          }).then(
            (page) => page.items,
            (error: unknown) => {
              this.failed('activity', error);
              return undefined;
            },
          )
        : null,
    ]);
    if (activity === undefined) unavailable.push('activity');
    const tiles = (wanted: readonly DashboardFigure[]) =>
      wanted.flatMap((figure) => {
        const value = figures(row.id, figure);
        return value === null ? [] : [tileOf(figure, value, figureHref(row.id, figure))];
      });
    return {
      archived: false,
      attention: tiles(ATTENTION_FIGURES).filter((tile) => tile.value > 0),
      now: tiles(NOW_FIGURES),
      upcoming: upcoming
        .sort((a, b) => a.date.localeCompare(b.date) || (a.at ?? 0) - (b.at ?? 0))
        .slice(0, DASHBOARD_LIMITS.upcoming)
        .map(
          ({ path, reference, ...line }): UpcomingLineDto => ({
            ...line,
            reference: typeof reference === 'function' ? reference(row.code) : reference,
            href: path.startsWith('/') ? path : `/projects/${row.id}/${path}`,
          }),
        ),
      charts: { eventsByMonth, actionsByMonth },
      activity: activity ?? null,
      generatedAt: input.now,
      unavailable,
    };
  }
}

/** The reader's roles in the company and in the project count together (O-45). */
function holds(viewer: SearchViewer, projectId: string, permission: string): boolean {
  return viewer.groups.some(
    ({ projectIds, granted }) =>
      granted.has(permission) && (projectIds === null || projectIds.includes(projectId)),
  );
}

function tileOf(figure: DashboardFigure, value: number, href: string): DashboardTileDto {
  return { figure, value, tone: value === 0 ? 'normal' : DASHBOARD_FIGURES[figure].tone, href };
}

/** The sum of what can be seen; null when nothing can. */
function total(values: readonly (number | null)[]): number | null {
  const seen = values.filter((value) => value !== null);
  return seen.length > 0 ? seen.reduce((sum, value) => sum + value, 0) : null;
}

function valuesOf<K extends DashboardFigure>(
  figures: readonly K[],
  value: (figure: K) => number | null,
): Record<K, number | null> {
  return Object.fromEntries(figures.map((figure) => [figure, value(figure)])) as Record<K, number | null>;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}

function eventSeries(counts: MonthlyCounts, range: MonthRange): EventsByMonthDto {
  return {
    months: range.months,
    series: SAFETY_EVENT_FAMILIES.map((key) => ({ key, values: counts[key] ?? [] })),
  };
}
