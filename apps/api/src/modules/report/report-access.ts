import type { ReportRunRow } from './report.schema';
import type { CompanyRow } from '../company';
import type { TenantCompany } from '../../core/context/tenant';
import type { Database } from '../../database/client';
import { ForbiddenError } from '../../core/errors/app-error';
import {
  type ListReport,
  type RecordReport,
  type ReportContext,
  type ReportDefinition,
  type ReportProject,
} from '../../platform/reporting';
import { acrossProjects, inJson, type SearchViewer } from '../../platform/search';
import { and, asc, eq } from 'drizzle-orm';
import { REPORT_LIMITS, zonedIsoDate } from '@hse/shared';
import { accessOverview, PermissionResolver } from '../identity';
import { project, ProjectDirectory } from '../project';
import { ReportAccessLostError } from './report.errors';

export const PROJECT_REPORTS = 'projects.reports.create';
export const WORKFORCE_REPORTS = 'reports.workforce.create';

export function tenantOfRow(row: CompanyRow): TenantCompany {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    defaultLanguage: row.defaultLanguage,
    timeZone: row.timeZone,
    logoFileId: row.logoFileId,
    readOnly: row.status === 'read_only',
  };
}

/** T-165: one place for "may this person make, see and open this report now?". */
export class ReportAccess {
  constructor(
    private readonly db: Database,
    private readonly clock: () => number,
  ) {}

  /** A fresh resolver each time: a report must not use permissions from before a change. */
  async viewer(tenant: TenantCompany, userId: string): Promise<SearchViewer> {
    return {
      ...(await accessOverview(new PermissionResolver(this.db, this.clock), userId, tenant.id)),
      today: zonedIsoDate(this.clock(), tenant.timeZone),
    };
  }

  /** May make it for the whole company. */
  forCompany(viewer: SearchViewer, report: ListReport): boolean {
    if (report.scope === 'projects') return false;
    const permission = report.scope === 'both' ? report.companyPermission : report.permission;
    return (
      viewer.company.has(WORKFORCE_REPORTS) &&
      permission !== undefined &&
      viewer.company.has(permission)
    );
  }

  private forProjects(report: ListReport, granted: ReadonlySet<string>): boolean {
    return (
      report.scope !== 'company' && granted.has(PROJECT_REPORTS) && granted.has(report.permission)
    );
  }

  /** May make this report somewhere. */
  offered(viewer: SearchViewer, report: ListReport): boolean {
    return (
      this.forCompany(viewer, report) ||
      viewer.groups.some(({ granted }) => this.forProjects(report, granted))
    );
  }

  /** Which projects each report may be made for, with one question to the database. */
  async projectsOf(
    viewer: SearchViewer,
    reports: readonly ListReport[],
  ): Promise<{ projects: ReportProject[]; allowed: (report: ListReport) => string[] }> {
    const some = acrossProjects(viewer, project.id, (granted) =>
      reports.some((report) => this.forProjects(report, granted)),
    );
    const projects = some
      ? await this.db
          .select({ id: project.id, code: project.code, name: project.name })
          .from(project)
          .where(and(eq(project.companyId, viewer.companyId), some))
          .orderBy(asc(project.code))
          .all()
      : [];
    return {
      projects,
      allowed: (report) => {
        const groups = viewer.groups.filter(({ granted }) => this.forProjects(report, granted));
        return projects
          .filter(({ id }) =>
            groups.some(({ projectIds }) => projectIds === null || projectIds.includes(id)),
          )
          .map(({ id }) => id);
      },
    };
  }

  /**
   * The projects of a report: those asked for, each of them allowed. Null = nothing was chosen: the
   * whole company where this person may, else all allowed projects. Empty = the whole company.
   */
  async projects(
    viewer: SearchViewer,
    report: ListReport,
    chosen: readonly string[] | 'company' | null,
  ): Promise<ReportProject[]> {
    if (!this.offered(viewer, report))
      throw chosen === null ? new ForbiddenError() : new ReportAccessLostError();
    if (chosen === 'company' || chosen === null || report.scope === 'company') {
      if (this.forCompany(viewer, report)) return [];
      if (chosen === 'company') throw new ReportAccessLostError();
    }
    const allowed = acrossProjects(viewer, project.id, (granted) =>
      this.forProjects(report, granted),
    );
    if (!allowed) throw new ReportAccessLostError();
    const rows = await this.db
      .select({ id: project.id, code: project.code, name: project.name })
      .from(project)
      .where(
        and(
          eq(project.companyId, viewer.companyId),
          allowed,
          chosen ? inJson(project.id, chosen) : undefined,
        ),
      )
      .orderBy(asc(project.code))
      .all();
    if (chosen && rows.length !== new Set(chosen).size) throw new ReportAccessLostError();
    if (rows.length === 0) throw new ReportAccessLostError();
    return rows;
  }

  /** O-349: the record opens for this person, and they hold both permissions in its project. */
  async record(
    context: ReportContext,
    report: RecordReport,
    recordId: string,
  ): Promise<{ project: ReportProject; reference: string }> {
    const located = await report.locate(context, recordId);
    const granted = await new PermissionResolver(this.db, this.clock).projectPermissions(
      context.userId,
      context.company.id,
      located.projectId,
    );
    if (!granted.has(PROJECT_REPORTS) || !granted.has(report.permission)) throw new ForbiddenError();
    const found = await new ProjectDirectory(this.db).get(context.company.id, located.projectId);
    if (!found) throw new ForbiddenError();
    return {
      project: { id: found.id, code: found.code, name: found.name },
      reference: located.reference,
    };
  }

  /** O-342: checked again at every download. */
  async assertStill(
    context: ReportContext,
    definition: ReportDefinition,
    run: ReportRunRow,
  ): Promise<void> {
    if (definition.scope === 'record') {
      await this.record(context, definition, run.recordId ?? '');
      return;
    }
    const viewer = await this.viewer(context.company, run.userId);
    await this.projects(viewer, definition, run.projectIds ?? 'company');
    if (run.needs?.some((permission) => !viewer.company.has(permission)))
      throw new ReportAccessLostError();
  }
}

export function keepSince(now: number): Date {
  const date = new Date(now);
  date.setUTCMonth(date.getUTCMonth() - REPORT_LIMITS.keepMonths);
  return date;
}
