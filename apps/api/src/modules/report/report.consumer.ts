import {
  REPORT_FILE_RULES,
  type ReportDocument,
  type ReportFailure,
  reportReference,
  reportRowLimit,
  reportRows,
} from '@hse/shared';
import { and, eq, lte, or, sql } from 'drizzle-orm';

import type { TenantCompany } from '../../core/context/tenant';
import { AppError, ValidationError } from '../../core/errors/app-error';
import type { Logger } from '../../core/logging/logger';
import type { Database } from '../../database/client';
import { UnitOfWork } from '../../database/unit-of-work';
import { FileStorageService } from '../../platform/file-storage';
import type { JobMessage, JobOutcome } from '../../platform/jobs';
import { NotificationService } from '../../platform/notification';
import {
  type PdfRenderer,
  PdfUnavailableError,
  type ReportContext,
  reportDefinition,
  reportHtml,
  ReportPhotos,
  type ReportPrint,
  reportXlsx,
} from '../../platform/reporting';
import { CompanyRepository } from '../company';
import { userNames } from '../identity';
import { ReportAccess, tenantOfRow } from './report-access';
import { reportFileName } from './report-file-name';
import { reportRun, type ReportRunRow } from './report.schema';
import { endRun, listInput } from './report.service';

export interface ReportConsumerDeps {
  db: Database;
  bucket: R2Bucket;
  images: ImagesBinding | undefined;
  renderer: PdfRenderer;
  logger: Logger;
  clock: () => number;
}

type ReportJob = Extract<JobMessage, { type: 'report.generate' }>;

/** The first try and two more (PLT-45 FR-6). */
export const REPORT_ATTEMPTS = 3;
const RETRY_SECONDS = 30;
/** A second copy of a message within this time belongs to a build that is still running. */
export const BUILDING_MS = 5 * 60_000;

/** A failure that no second try can repair. */
class ReportFailedError extends Error {
  constructor(readonly failure: ReportFailure) {
    super(failure);
  }
}

/**
 * T-169: builds one requested report. The same message may come twice: only one of them takes the
 * run, and a finished run is never made again.
 */
export async function processReportJob(
  deps: ReportConsumerDeps,
  job: ReportJob,
): Promise<JobOutcome> {
  const now = deps.clock();
  const run = await deps.db
    .update(reportRun)
    .set({
      state: 'building',
      startedAt: new Date(now),
      attempts: sql`${reportRun.attempts} + 1`,
    })
    .where(
      and(
        eq(reportRun.id, job.runId),
        or(
          eq(reportRun.state, 'queued'),
          and(
            eq(reportRun.state, 'building'),
            lte(reportRun.startedAt, new Date(now - BUILDING_MS)),
          ),
        ),
      ),
    )
    .returning()
    .get();
  // `get` answers undefined when no row matched, whatever its type says.
  if (!(run as ReportRunRow | undefined)) return { kind: 'done' };

  try {
    // US-117 FR-7: a report that waited in the queue isn't built for a suspended company.
    if (!(await new CompanyRepository(deps.db).mayBeContacted(run.companyId))) {
      throw new ReportFailedError('access_changed');
    }
    if (run.attempts > REPORT_ATTEMPTS) throw new ReportFailedError('unexpected');
    await build(deps, run);
    return { kind: 'done' };
  } catch (error) {
    const failure = failureOf(error);
    const again = !(error instanceof ReportFailedError) && !(error instanceof AppError);
    // Never a filter's text or a record's content: only what kind of failure it was.
    deps.logger.error('report failed', {
      runId: run.id,
      report: run.reportKey,
      attempt: run.attempts,
      failure,
      reason: error instanceof PdfUnavailableError ? error.message : nameOf(error),
    });
    if (again && run.attempts < REPORT_ATTEMPTS) {
      await deps.db
        .update(reportRun)
        .set({ state: 'queued' })
        .where(and(eq(reportRun.id, run.id), eq(reportRun.state, 'building')));
      return { kind: 'retry', delaySeconds: RETRY_SECONDS * run.attempts };
    }
    await failRun(deps, run, failure);
    return { kind: 'done' };
  }
}

const nameOf = (error: unknown) => (error instanceof Error ? error.name : 'unknown');

function failureOf(error: unknown): ReportFailure {
  if (error instanceof ReportFailedError) return error.failure;
  if (error instanceof PdfUnavailableError) return 'pdf_unavailable';
  if (error instanceof AppError) {
    if (error.status === 403) return 'access_changed';
    if (error.status === 404 || error.status === 409) return 'record_unavailable';
    if (error instanceof ValidationError) return 'unexpected';
    if (error.status === 422) return 'too_large';
  }
  return 'unexpected';
}

/** Ends a run without a file and tells the person who asked. */
export async function failRun(
  deps: Pick<ReportConsumerDeps, 'db' | 'clock'>,
  run: ReportRunRow,
  failure: ReportFailure,
): Promise<void> {
  // T-179: a suspended company hears nothing; the run itself ends all the same.
  const tell = await new CompanyRepository(deps.db).mayBeContacted(run.companyId);
  await new UnitOfWork(deps.db)
    .add(
      endRun(deps.db, run.id, {
        state: 'failed',
        errorCode: failure,
        finishedAt: new Date(deps.clock()),
      }),
      ...(tell ? notice(deps, run, 'report.failed') : []),
    )
    .commit();
}

function notice(
  deps: Pick<ReportConsumerDeps, 'db' | 'clock'>,
  run: ReportRunRow,
  type: 'report.ready' | 'report.failed',
) {
  return new NotificationService(deps.db, deps.clock).entries({
    type,
    companyId: run.companyId,
    projectId: run.projectIds?.length === 1 ? (run.projectIds[0] ?? null) : null,
    entityType: 'report_run',
    entityId: run.id,
    actorUserId: null,
    params: {
      reportKey: run.reportKey,
      recordReference: run.recordReference,
      reportFormat: run.format,
    },
    recipients: [run.userId],
  });
}

/** The document, with the person's access as it is now (T-165). */
async function documentOf(
  deps: ReportConsumerDeps,
  run: ReportRunRow,
  tenant: TenantCompany,
): Promise<ReportDocument> {
  const definition = reportDefinition(run.reportKey);
  if (!definition) throw new ReportFailedError('unexpected');
  const access = new ReportAccess(deps.db, deps.clock);
  const context: ReportContext = {
    db: deps.db,
    bucket: deps.bucket,
    company: tenant,
    userId: run.userId,
    language: run.language,
    clock: deps.clock,
  };
  if (definition.scope === 'record') {
    await access.record(context, definition, run.recordId ?? '');
    return definition.build(context, run.recordId ?? '');
  }
  const viewer = await access.viewer(tenant, run.userId);
  if (run.needs?.some((permission) => !viewer.company.has(permission)))
    throw new ReportFailedError('access_changed');
  const input = await listInput(
    access,
    context,
    viewer,
    definition,
    {
      from: run.dateFrom ?? '',
      to: run.dateTo ?? '',
      filters: run.filters,
    },
    run.projectIds ?? 'company',
  );
  return definition.build(input);
}

async function build(deps: ReportConsumerDeps, run: ReportRunRow): Promise<void> {
  const companyRow = await new CompanyRepository(deps.db).findById(run.companyId);
  if (!companyRow || !['active', 'read_only'].includes(companyRow.status))
    throw new ReportFailedError('access_changed');
  const tenant = tenantOfRow(companyRow);
  const document = await documentOf(deps, run, tenant);
  const rows = reportRows(document);
  // Rows added since the count at the request.
  if (rows > reportRowLimit(run.format)) throw new ReportFailedError('too_large');

  const files = new FileStorageService(deps.db, deps.bucket, deps.clock);
  const name = reportFileName(run, document, tenant);
  const print = {
    language: run.language,
    timeZone: tenant.timeZone,
    companyName: tenant.name,
    madeBy: (await userNames(deps.db, [run.userId])).get(run.userId) ?? '',
    madeAt: deps.clock(),
    reference: reportReference(run.id),
  };
  const bytes =
    run.format === 'xlsx'
      ? await reportXlsx(document, print)
      : await pdf(deps, tenant, document, print, files);
  if (bytes.length > REPORT_FILE_RULES.maxBytes) throw new ReportFailedError('too_large');

  const stored = await files.store({
    companyId: run.companyId,
    category: 'report_file',
    uploadedBy: run.userId,
    file: new File([bytes], name),
  });
  try {
    // T-170: the file and "ready" in one step. The trigger refuses a run that ended meanwhile.
    await new UnitOfWork(deps.db)
      .add(
        stored.statement,
        endRun(deps.db, run.id, {
          state: 'ready',
          rowCount: rows,
          fileId: stored.row.id,
          fileName: stored.row.fileName,
          sizeBytes: stored.row.sizeBytes,
          checksum: stored.row.checksum,
          finishedAt: new Date(deps.clock()),
        }),
        ...notice(deps, run, 'report.ready'),
      )
      .commit();
  } catch (error) {
    await files.discard(stored);
    const current = await deps.db
      .select({ state: reportRun.state })
      .from(reportRun)
      .where(eq(reportRun.id, run.id))
      .get();
    // Another copy ended it first: nothing left to do.
    if (current?.state === 'ready' || current?.state === 'failed') return;
    throw error;
  }
}

async function pdf(
  deps: ReportConsumerDeps,
  tenant: TenantCompany,
  document: ReportDocument,
  print: Omit<ReportPrint, 'logo' | 'photos'>,
  files: FileStorageService,
): Promise<Uint8Array<ArrayBuffer>> {
  const pictures = new ReportPhotos(files, tenant.id, deps.images);
  const html = reportHtml(document, {
    ...print,
    logo: await pictures.logo(tenant.logoFileId),
    photos: await pictures.load(
      document.blocks.flatMap((block) =>
        block.kind === 'photos' ? block.items.map((item) => item.fileId) : [],
      ),
    ),
  });
  return deps.renderer.render(html);
}

