import {
  type createReportRunRequestSchema,
  generateId,
  reportRangeSchema,
  type ReportListDto,
  type ReportPreviewDto,
  REPORT_LIMITS,
  reportReference,
  reportRowLimit,
  reportRows,
  type ReportRunDto,
  type ReportRunPageDto,
  zonedDayStart,
  zonedIsoDate,
} from '@hse/shared';
import { and, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import type { z } from 'zod';

import type { Principal } from '../../core/auth/principal';
import type { IdempotencyClaim } from '../../core/context/app-context';
import type { TenantCompany } from '../../core/context/tenant';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/app-error';
import type { RequestMeta } from '../../core/http/request-meta';
import type { Logger } from '../../core/logging/logger';
import type { Database } from '../../database/client';
import { type Statement, UnitOfWork } from '../../database/unit-of-work';
import { AuditLogService } from '../../platform/audit-log';
import { FileStorageService, type OpenedFile } from '../../platform/file-storage';
import { publishJobs } from '../../platform/jobs';
import { NotificationService } from '../../platform/notification';
import {
  type ListReport,
  type ReportContext,
  type ReportDefinition,
  reportDefinition,
  reportDefinitions,
  type ReportInput,
} from '../../platform/reporting';
import type { SearchViewer } from '../../platform/search';
import { IdempotencyService } from '../../platform/sync';
import { ProjectDirectory } from '../project';
import { keepSince, ReportAccess } from './report-access';
import {
  ReportFileRemovedError,
  ReportLimitError,
  ReportNotReadyError,
  ReportTooLargeError,
} from './report.errors';
import { reportRun, type ReportRunRow } from './report.schema';

export interface ReportDeps {
  db: Database;
  bucket: R2Bucket;
  queue: Queue;
  clock: () => number;
  meta: RequestMeta;
  logger: Logger;
}

type CreateInput = z.output<typeof createReportRunRequestSchema>;

/** What a person asked for, checked against the report and their access. */
interface Range {
  from?: string | undefined;
  to?: string | undefined;
  projectIds?: string[] | undefined;
  filters: Record<string, string>;
}

/** Checks the period, projects and filters, and gathers what a list report is built from. */
export async function listInput(
  access: ReportAccess,
  context: ReportContext,
  viewer: SearchViewer,
  report: ListReport,
  range: Range,
  /** The projects of a stored run; there may be more than a person can choose. */
  stored?: readonly string[] | 'company',
): Promise<ReportInput<unknown>> {
  const period = reportRangeSchema.safeParse(
    report.period === false ? { ...range, from: viewer.today, to: viewer.today } : range,
  );
  if (!period.success) throw new ValidationError(issuesOf(period.error.issues));
  const filters = report.filters.safeParse(range.filters);
  if (!filters.success) throw new ValidationError(issuesOf(filters.error.issues, ['filters']));
  const projects = await access.projects(viewer, report, stored ?? period.data.projectIds ?? null);
  if (report.oneProject && projects.length !== 1)
    throw new ValidationError([{ path: 'projectIds', message: 'oneProject' }]);
  // A place belongs to one project.
  if (range.filters.place && projects.length !== 1)
    throw new ValidationError([{ path: 'filters.place', message: 'oneProject' }]);
  return {
    ...context,
    viewer,
    projects,
    from: period.data.from,
    to: period.data.to,
    filters: filters.data,
  };
}

const issuesOf = (issues: readonly z.core.$ZodIssue[], under: string[] = []) =>
  issues.map((issue) => ({
    path: [...under, ...issue.path.map(String)].join('.'),
    message: issue.message,
  }));

/** PLT-45: what people ask of the reporting engine. Building happens in the queue (T-169). */
export class ReportService {
  private readonly access: ReportAccess;
  private readonly audit: AuditLogService;

  constructor(private readonly deps: ReportDeps) {
    this.access = new ReportAccess(deps.db, deps.clock);
    this.audit = new AuditLogService(deps.db, deps.meta, deps.clock);
  }

  private context(
    tenant: TenantCompany,
    principal: Principal,
    language: 'en' | 'ar',
  ): ReportContext {
    const { db, bucket, clock } = this.deps;
    return { db, bucket, clock, company: tenant, userId: principal.userId, language };
  }

  /** The reports with a page of their own. */
  async list(tenant: TenantCompany, principal: Principal): Promise<ReportListDto> {
    const viewer = await this.access.viewer(tenant, principal.userId);
    const offered = reportDefinitions()
      .filter((report): report is ListReport => report.scope !== 'record')
      .filter((report) => this.access.offered(viewer, report));
    const reports = offered.filter((report) => !report.listOnly);
    const { projects, allowed } = await this.access.projectsOf(viewer, reports);
    return {
      reports: reports.map((report) => ({
        key: report.key,
        scope: report.scope,
        formats: [...report.formats],
        period: report.period !== false,
        company: this.access.forCompany(viewer, report),
        projectIds: allowed(report),
      })),
      exports: offered.filter((report) => report.listOnly).map(({ key }) => key),
      projects,
      mayReport:
        viewer.company.has('reports.workforce.create') ||
        viewer.groups.some(({ granted }) => granted.has('projects.reports.create')),
    };
  }

  /** The same document the file is made from (PLT-45 FR-2). */
  async preview(
    tenant: TenantCompany,
    principal: Principal,
    key: string,
    language: 'en' | 'ar',
    range: Range,
  ): Promise<ReportPreviewDto> {
    const report = reportDefinition(key);
    // An exported list is seen on its own page.
    if (!report || report.scope === 'record' || report.listOnly) throw new NotFoundError();
    const context = this.context(tenant, principal, language);
    const viewer = await this.access.viewer(tenant, principal.userId);
    const input = await listInput(this.access, context, viewer, report, range);
    // A preview is a page, not a file: the limit of a PDF holds for it.
    const limit = REPORT_LIMITS.pdfRows;
    const count = (await report.count?.(input)) ?? 0;
    if (count > limit) throw new ReportTooLargeError(count, limit);
    const document = await report.build(input);
    const rows = reportRows(document);
    if (rows > limit) throw new ReportTooLargeError(rows, limit);
    return {
      document,
      rows,
      limits: { pdf: REPORT_LIMITS.pdfRows, xlsx: REPORT_LIMITS.xlsxRows },
      generatedAt: this.deps.clock(),
    };
  }

  private async assertBelowLimits(tenant: TenantCompany, userId: string): Promise<void> {
    const dayStart = zonedDayStart(
      zonedIsoDate(this.deps.clock(), tenant.timeZone),
      tenant.timeZone,
    );
    const mine = and(eq(reportRun.companyId, tenant.id), eq(reportRun.userId, userId));
    const counts = await this.deps.db
      .select({
        today: sql<number>`coalesce(sum(${reportRun.createdAt} >= ${dayStart}), 0)`,
        unfinished: sql<number>`coalesce(sum(${reportRun.state} in ('queued', 'building')), 0)`,
      })
      .from(reportRun)
      // Nothing waits longer than an hour (`reports.recover`), so two days are enough.
      .where(and(mine, gte(reportRun.createdAt, new Date(dayStart - 86_400_000))))
      .get();
    if ((counts?.unfinished ?? 0) >= REPORT_LIMITS.runsAtOnce) throw new ReportLimitError('at_once');
    if ((counts?.today ?? 0) >= REPORT_LIMITS.runsPerDay) throw new ReportLimitError('day');
  }

  async create(
    tenant: TenantCompany,
    principal: Principal,
    request: CreateInput,
    claim?: IdempotencyClaim,
  ): Promise<ReportRunDto> {
    const definition = reportDefinition(request.reportKey);
    if (!definition) throw new NotFoundError();
    if (!definition.formats.includes(request.format))
      throw new ValidationError([{ path: 'format', message: 'invalid' }]);
    const context = this.context(tenant, principal, request.language);

    const row = await this.newRun(context, definition, request);
    await this.assertBelowLimits(tenant, principal.userId);

    const work = new UnitOfWork(this.deps.db).add(
      this.deps.db.insert(reportRun).values(row),
      this.audit.entry({
        action: 'report.created',
        actorUserId: principal.userId,
        companyId: tenant.id,
        projectId: row.projectIds?.length === 1 ? (row.projectIds[0] ?? null) : null,
        entityType: 'report_run',
        entityId: row.id,
        newValue: {
          report: row.reportKey,
          format: row.format,
          from: row.dateFrom,
          to: row.dateTo,
          filters: row.filters,
          projectIds: row.projectIds,
          record: row.recordReference,
          ...(row.needs ? { needs: row.needs } : {}),
        },
      }),
      ...(definition.scope === 'record'
        ? ((await definition.history?.(context, row.recordId ?? '')) ?? [])
        : []),
    );
    if (claim)
      work.add(
        new IdempotencyService(this.deps.db, this.deps.clock).record(claim, {
          companyId: tenant.id,
          userId: principal.userId,
          resourceType: 'report_run',
          resourceId: row.id,
          statusCode: 200,
        }),
      );
    await work.commit();
    // A message that is lost here is sent again by `reports.recover`.
    await publishJobs(
      this.deps.queue,
      [{ type: 'report.generate', runId: row.id }],
      this.deps.logger,
    );
    const [dto] = await this.dtos([row]);
    if (!dto) throw new NotFoundError();
    return dto;
  }

  private async newRun(
    context: ReportContext,
    definition: ReportDefinition,
    request: CreateInput,
  ): Promise<ReportRunRow> {
    const base = {
      id: generateId(),
      companyId: context.company.id,
      userId: context.userId,
      reportKey: definition.key,
      format: request.format,
      language: request.language,
      state: 'queued' as const,
      attempts: 0,
      rowCount: null,
      fileId: null,
      fileName: null,
      sizeBytes: null,
      checksum: null,
      errorCode: null,
      fileRemovedAt: null,
      createdAt: new Date(this.deps.clock()),
      startedAt: null,
      finishedAt: null,
    };
    if (definition.scope === 'record') {
      if (!request.recordId)
        throw new ValidationError([{ path: 'recordId', message: 'required' }]);
      const { project, reference } = await this.access.record(context, definition, request.recordId);
      return {
        ...base,
        filters: {},
        dateFrom: null,
        dateTo: null,
        needs: null,
        projectIds: [project.id],
        recordId: request.recordId,
        recordReference: reference,
      };
    }
    const viewer = await this.access.viewer(context.company, context.userId);
    const input = await listInput(this.access, context, viewer, definition, request);
    const count = (await definition.count?.(input)) ?? 0;
    const limit = reportRowLimit(request.format);
    if (count > limit) throw new ReportTooLargeError(count, limit);
    return {
      ...base,
      filters: request.filters,
      dateFrom: definition.period === false ? null : input.from,
      dateTo: definition.period === false ? null : input.to,
      // "All projects" means those of this moment: the file names exactly these. Null = company.
      projectIds: input.projects.length === 0 ? null : input.projects.map(({ id }) => id),
      needs: neededBy(definition, input),
      recordId: null,
      recordReference: null,
    };
  }

  private async dtos(rows: readonly ReportRunRow[]): Promise<ReportRunDto[]> {
    const [first] = rows;
    if (!first) return [];
    const projects = await new ProjectDirectory(this.deps.db).getMany(first.companyId, [
      ...new Set(rows.flatMap((row) => row.projectIds ?? [])),
    ]);
    return rows.map((row) => ({
      id: row.id,
      reference: reportReference(row.id),
      reportKey: row.reportKey,
      format: row.format,
      language: row.language,
      state: row.state,
      failure: row.errorCode,
      recordReference: row.recordReference,
      recordId: row.recordId,
      projects: (row.projectIds ?? []).flatMap((id) => {
        const found = projects.get(id);
        return found ? [{ id, code: found.code, name: found.name }] : [];
      }),
      from: row.dateFrom,
      to: row.dateTo,
      filters: row.filters,
      rows: row.rowCount,
      fileName: row.fileName,
      sizeBytes: row.sizeBytes,
      fileRemoved: row.fileRemovedAt !== null,
      createdAt: row.createdAt.getTime(),
      finishedAt: row.finishedAt?.getTime() ?? null,
    }));
  }

  /** My reports: one's own runs of the last 12 months, newest first. */
  async runs(
    tenant: TenantCompany,
    principal: Principal,
    query: { before?: string | undefined; limit: number },
  ): Promise<ReportRunPageDto> {
    const [at, id] = query.before?.split('_') ?? [];
    const rows = await this.deps.db
      .select()
      .from(reportRun)
      .where(
        and(
          eq(reportRun.companyId, tenant.id),
          eq(reportRun.userId, principal.userId),
          gte(reportRun.createdAt, keepSince(this.deps.clock())),
          at && id
            ? or(
                lt(reportRun.createdAt, new Date(Number(at))),
                and(eq(reportRun.createdAt, new Date(Number(at))), lt(reportRun.id, id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(reportRun.createdAt), desc(reportRun.id))
      .limit(query.limit + 1)
      .all();
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: await this.dtos(page),
      nextBefore:
        rows.length > query.limit && last
          ? `${String(last.createdAt.getTime())}_${last.id}`
          : null,
    };
  }

  /** Another person's run is "not found" (O-342). */
  private async own(tenant: TenantCompany, principal: Principal, id: string): Promise<ReportRunRow> {
    const row = await this.deps.db
      .select()
      .from(reportRun)
      .where(
        and(
          eq(reportRun.id, id),
          eq(reportRun.companyId, tenant.id),
          eq(reportRun.userId, principal.userId),
        ),
      )
      .get();
    if (!row) throw new NotFoundError();
    return row;
  }

  /**
   * One run, asked for every few seconds while its page is open. Whoever sees it finished here
   * needs no notification any more, so it is marked as read (O-347).
   */
  async run(tenant: TenantCompany, principal: Principal, id: string): Promise<ReportRunDto> {
    const row = await this.own(tenant, principal, id);
    if (row.state === 'ready' || row.state === 'failed')
      await new NotificationService(this.deps.db, this.deps.clock).markEntityRead(
        principal.userId,
        tenant.id,
        { type: 'report_run', id: row.id },
      );
    const [dto] = await this.dtos([row]);
    if (!dto) throw new NotFoundError();
    return dto;
  }

  async open(
    tenant: TenantCompany,
    principal: Principal,
    id: string,
  ): Promise<{ file: OpenedFile; name: string }> {
    const row = await this.own(tenant, principal, id);
    if (row.fileRemovedAt !== null) throw new ReportFileRemovedError();
    if (row.state !== 'ready' || !row.fileId) throw new ReportNotReadyError();
    const definition = reportDefinition(row.reportKey);
    if (!definition) throw new ForbiddenError();
    await this.access.assertStill(
      this.context(tenant, principal, row.language),
      definition,
      row,
    );
    const file = await new FileStorageService(
      this.deps.db,
      this.deps.bucket,
      this.deps.clock,
    ).open(row.fileId, tenant.id);
    if (!file) throw new ReportFileRemovedError();
    await this.audit.record({
      action: 'report.downloaded',
      actorUserId: principal.userId,
      companyId: tenant.id,
      projectId: row.projectIds?.length === 1 ? (row.projectIds[0] ?? null) : null,
      entityType: 'report_run',
      entityId: row.id,
      newValue: { report: row.reportKey, format: row.format, record: row.recordReference },
    });
    return { file, name: row.fileName ?? file.row.fileName };
  }
}

const neededBy = (definition: ListReport, input: ReportInput<unknown>): string[] | null => {
  const needs = definition.needs?.(input) ?? [];
  return needs.length > 0 ? needs : null;
};

/** Statements that finish a run; the trigger refuses a second end (T-170). */
export function endRun(
  db: Database,
  id: string,
  values: Partial<ReportRunRow> & { state: 'ready' | 'failed'; finishedAt: Date },
): Statement {
  return db.update(reportRun).set(values).where(eq(reportRun.id, id));
}

export const UNFINISHED = inArray(reportRun.state, ['queued', 'building']);
