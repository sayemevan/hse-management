import {
  CALENDAR_LIMITS,
  type CalendarDayDto,
  type CalendarDaysDto,
  type CalendarEntriesDto,
  type CalendarEntryDto,
  type CalendarDaysQuery,
  type CalendarEntriesQuery,
  type CalendarType,
  zonedIsoDate,
} from '@hse/shared';
import { and, eq, ne } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { TenantCompany } from '../../core/context/tenant';
import type { Database } from '../../database/client';
import {
  askDays,
  askEntries,
  calendarDays,
  type CalendarHit,
  type CalendarInput,
  sortHits,
} from '../../platform/calendar';
import { type Ask, runDashboard } from '../../platform/dashboard';
import { acrossProjects } from '../../platform/search';
import { accessOverview, type PermissionResolver, WorkforceUserLinks } from '../identity';
import { project } from '../project';

export interface CalendarDeps {
  db: Database;
  resolver: PermissionResolver;
  clock: () => number;
  requestId?: string;
}

interface ProjectName {
  id: string;
  code: string;
  name: string;
}

/** US-118: every number and entry comes from the module's own source (T-187). */
export class CalendarService {
  constructor(private readonly deps: CalendarDeps) {}

  private async input(
    tenant: TenantCompany,
    principal: Principal,
    query: Omit<CalendarDaysQuery, 'lines'>,
  ): Promise<{ input: CalendarInput; projects: ProjectName[] }> {
    const { db, resolver } = this.deps;
    const now = this.deps.clock();
    const today = zonedIsoDate(now, tenant.timeZone);
    const [overview, ownMemberId] = await Promise.all([
      accessOverview(resolver, principal.userId, tenant.id),
      new WorkforceUserLinks(db).memberOf(principal.userId, tenant.id),
    ]);
    const viewer = { ...overview, today };
    const visible = acrossProjects(viewer, project.id, (granted) => granted.has('projects.view'));
    const projects = visible
      ? await db
          .select({ id: project.id, code: project.code, name: project.name })
          .from(project)
          .where(
            and(
              eq(project.companyId, tenant.id),
              ne(project.status, 'archived'),
              query.project ? eq(project.id, query.project) : undefined,
              visible,
            ),
          )
          .all()
      : [];
    return {
      projects,
      input: {
        db,
        viewer,
        projectIds: projects.map((row) => row.id),
        oneProject: query.project !== undefined,
        mine: query.scope === 'mine',
        ownMemberId,
        now,
        today,
        days: calendarDays(query.from, query.to, tenant.timeZone),
      },
    };
  }

  private run(asks: readonly Ask<CalendarType>[]): Promise<CalendarType[]> {
    return runDashboard(this.deps.db, asks, (type, error) => {
      // Never the parameters: a database error quotes them.
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'calendar source failed',
          requestId: this.deps.requestId,
          type,
          error: error instanceof Error ? error.name : 'unknown',
        }),
      );
    });
  }

  /** How much stands on each day. */
  async days(
    tenant: TenantCompany,
    principal: Principal,
    query: CalendarDaysQuery,
  ): Promise<CalendarDaysDto> {
    const { input, projects } = await this.input(tenant, principal, query);
    const days = new Map<string, CalendarDayDto>();
    const hits: CalendarHit[] = [];
    const asks = askDays(input, query.type, (counts) => {
      for (const { date, type, count } of counts) {
        const day = days.get(date) ?? { date, counts: {}, lines: [] };
        day.counts[type] = (day.counts[type] ?? 0) + count;
        days.set(date, day);
      }
    });
    if (query.lines > 0)
      asks.push(
        ...askEntries(input, query.type, { eachDay: query.lines }, (found) => {
          hits.push(...found);
        }),
      );
    const unavailable = await this.run(asks);
    for (const entry of entriesOf(sortHits(hits, input), projects)) {
      const lines = days.get(entry.date)?.lines;
      if (lines && lines.length < query.lines) lines.push(entry);
    }
    return {
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
      unavailable,
    };
  }

  /** The entries themselves, a page of 100 at a time. */
  async entries(
    tenant: TenantCompany,
    principal: Principal,
    query: CalendarEntriesQuery,
  ): Promise<CalendarEntriesDto> {
    const { input, projects } = await this.input(tenant, principal, query);
    const end = query.page * CALENDAR_LIMITS.pageSize;
    const hits: CalendarHit[] = [];
    // Each kind gives its first ones up to this page: the page is among them.
    const unavailable = await this.run(
      askEntries(input, query.type, { all: end + 1 }, (found) => {
        hits.push(...found);
      }),
    );
    return {
      items: entriesOf(
        sortHits(hits, input).slice(end - CALENDAR_LIMITS.pageSize, end),
        projects,
      ),
      more: hits.length > end,
      unavailable,
    };
  }
}

/** With the project's code in the reference and in the address. */
function entriesOf(hits: readonly CalendarHit[], projects: readonly ProjectName[]): CalendarEntryDto[] {
  const names = new Map(projects.map((row) => [row.id, row]));
  return hits.map(({ projectId, path, reference, ...hit }) => {
    const its = (projectId ? names.get(projectId) : undefined) ?? null;
    const inside = path === '' ? '' : `/${path}`;
    return {
      ...hit,
      reference: typeof reference === 'function' ? reference(its?.code ?? '') : reference,
      project: its,
      href: path.startsWith('/') ? path : `/projects/${projectId ?? ''}${inside}`,
    };
  });
}
