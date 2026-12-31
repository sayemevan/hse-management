import { z } from 'zod';

import type { InspectionStatus } from '../inspections/inspection-contracts';
import type { PermitStatus } from '../permits/permit-contracts';
import type { SafetySeverity } from '../safety-events/safety-event-contracts';
import { daysBetween } from '../workforce/workforce-rules';

/** PLT-45: the one reporting engine (Doc 30). */
export const REPORT_FORMATS = ['pdf', 'xlsx'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

/** `both`: for chosen projects, or for the whole company by those who may (US-114). */
export const REPORT_SCOPES = ['projects', 'company', 'both', 'record'] as const;
export type ReportScope = (typeof REPORT_SCOPES)[number];

/** T-169. `ready` and `failed` are final: a finished run never changes (T-170). */
export const REPORT_RUN_STATES = ['queued', 'building', 'ready', 'failed'] as const;
export type ReportRunState = (typeof REPORT_RUN_STATES)[number];

/** Why a run failed; the web app writes the sentence. */
export const REPORT_FAILURES = [
  'access_changed',
  'record_unavailable',
  'too_large',
  'pdf_unavailable',
  'timeout',
  'unexpected',
] as const;
export type ReportFailure = (typeof REPORT_FAILURES)[number];

export const REPORT_LIMITS = {
  /** O-340: table rows of a file. */
  pdfRows: 1_000,
  xlsxRows: 20_000,
  /** O-336. */
  periodDays: 366,
  projects: 50,
  /** O-343: per person, by the day of the company time zone. */
  runsPerDay: 50,
  runsAtOnce: 3,
  /** O-341. */
  keepMonths: 12,
  /** US-069: photos of a PDF. */
  photoLongEdge: 1_200,
  photosPerItem: 4,
  photosPerEvent: 8,
  photosPerReport: 60,
} as const;

export const REPORT_FILE_RULES = {
  maxBytes: 25 * 1024 * 1024,
  contentTypes: [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
} as const;

/** The reports of one record (O-349). */
export const RECORD_REPORTS = {
  inspection: 'inspections.record',
  permit: 'permits.record',
  safety_event: 'safety_events.record',
} as const;
export type RecordReportKey = (typeof RECORD_REPORTS)[keyof typeof RECORD_REPORTS];

/** What the module's page needs beside `projects.reports.create`. */
export const RECORD_REPORT_PERMISSIONS: Record<RecordReportKey, string> = {
  'inspections.record': 'projects.inspections.view',
  'permits.record': 'projects.permits.view',
  'safety_events.record': 'projects.safety_events.view',
};

// ---- Which records have a PDF (US-066 – US-068): the button and the API use the same rule ----------

/** Submitted or later. Cancelled ones too, when the inspection had been started. */
export function inspectionHasReport(item: { status: InspectionStatus; cancelled: boolean }): boolean {
  if (item.cancelled) return item.status !== 'draft';
  return item.status !== 'draft' && item.status !== 'in_progress';
}

/** Approved or later, also when it was cancelled after its approval. */
export function permitHasReport(item: { status: PermitStatus; approvedAt: number | null }): boolean {
  return item.approvedAt !== null && item.status !== 'draft' && item.status !== 'pending';
}

/** Reviewed: its severity was decided. The status alone can still say "Reported" after that. */
export function safetyEventHasReport(item: { severity: SafetySeverity | null }): boolean {
  return item.severity !== null;
}

// ---- The report document (T-166): preview, PDF and Excel are made from it --------------------------

export const REPORT_COLUMN_TYPES = [
  'text',
  'number',
  'percent',
  'date',
  'datetime',
  /** Codes such as `RMX-02-PTW-0014`: always left to right. */
  'reference',
  /** A word from a fixed list, already in the reader's language. */
  'status',
] as const;
export type ReportColumnType = (typeof REPORT_COLUMN_TYPES)[number];

/** Days are `YYYY-MM-DD`, times are epoch ms, percentages 0 – 100. Empty = null. */
export type ReportValue = string | number | null;

export interface ReportColumn {
  key: string;
  label: string;
  type: ReportColumnType;
  /** A share of the width for long texts (default 1). */
  weight?: number;
}

export interface ReportDetail {
  label: string;
  type: ReportColumnType;
  value: ReportValue;
}

export type ReportBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'text'; text: string; tone?: 'plain' | 'note' }
  | { kind: 'figures'; items: { label: string; value: ReportValue; type: ReportColumnType }[] }
  | { kind: 'details'; items: ReportDetail[] }
  | {
      kind: 'table';
      title: string;
      columns: ReportColumn[];
      rows: ReportValue[][];
      /** Shown in place of a table without rows. */
      empty: string;
      /** The page of each row's record or list, for the preview only. */
      links?: (string | null)[];
    }
  | {
      kind: 'chart';
      title: string;
      form: 'bars' | 'columns';
      labels: string[];
      series: { name: string; values: number[] }[];
      stacked?: boolean;
    }
  /** Photos by file id; the engine reads them for the file. */
  | { kind: 'photos'; items: { fileId: string; caption: string }[]; leftOut: number };

export interface ReportDocument {
  /** The title of the page and of the file's properties. */
  title: string;
  /** `RMX-02-INS-0044`, for the report of a record. */
  reference: string | null;
  /** The record's status in words. */
  status: string | null;
  /** On every page: "Cancelled", "Copy made on …". */
  everyPage: string[];
  /** The projects covered, so that a part is never taken for the whole. */
  projects: { code: string; name: string }[];
  /** Said in place of the projects when the content isn't about some of them. */
  covers?: string;
  /** Null for the report of a record. */
  period: { from: string; to: string } | null;
  /** Each filter in words; null for the report of a record. */
  filters: { label: string; value: string }[] | null;
  blocks: ReportBlock[];
}

/** O-340: counted over all tables. */
export function reportRows(document: Pick<ReportDocument, 'blocks'>): number {
  return document.blocks.reduce(
    (sum, block) => (block.kind === 'table' ? sum + block.rows.length : sum),
    0,
  );
}

export function reportRowLimit(format: ReportFormat): number {
  return format === 'pdf' ? REPORT_LIMITS.pdfRows : REPORT_LIMITS.xlsxRows;
}

// ---- Requests --------------------------------------------------------------------------------

const day = z.iso.date();

/** Projects and period of a report; the module's own filters are checked by its schema. */
export const reportRangeSchema = z
  .object({
    from: day,
    to: day,
    /** Several ids, or none for all projects the person may report on. */
    projectIds: z.array(z.uuid()).min(1).max(REPORT_LIMITS.projects).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.from > value.to)
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'endBeforeStart' });
    else if (daysBetween(value.from, value.to) + 1 > REPORT_LIMITS.periodDays)
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'tooLong' });
  });
export type ReportRange = z.output<typeof reportRangeSchema>;

const filters = z.record(z.string().max(40), z.string().max(2_000)).default({});

export const createReportRunRequestSchema = z
  .object({
    reportKey: z.string().regex(/^[a-z_]+\.[a-z_]+$/),
    format: z.enum(REPORT_FORMATS),
    /** The language of the person asking (D-22); fixed for the run. */
    language: z.enum(['en', 'ar']),
    /** The report of one record. */
    recordId: z.uuid().optional(),
    from: day.optional(),
    to: day.optional(),
    projectIds: z.array(z.uuid()).min(1).max(REPORT_LIMITS.projects).optional(),
    filters,
  })
  .strict();
export type CreateReportRunRequest = z.input<typeof createReportRunRequestSchema>;

/** The address of a preview: the range, the language, and the report's own filters beside them. */
export const reportPreviewQuerySchema = z
  .object({
    language: z.enum(['en', 'ar']),
    from: day.optional(),
    to: day.optional(),
    projects: z.string().max(2_000).optional(),
  })
  .loose();

export const reportRunListQuerySchema = z.object({
  /** Cursor: `<createdAt>_<id>` of the last row of the previous page. */
  before: z
    .string()
    .regex(/^\d+_[0-9a-f-]{36}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

// ---- Answers ---------------------------------------------------------------------------------

export interface ReportInfoDto {
  key: string;
  scope: ReportScope;
  formats: ReportFormat[];
  /** False: the report shows how things are now and has no period. */
  period: boolean;
  /** This person may make it for the whole company. */
  company: boolean;
  /** The projects this person may choose; ids of `ReportListDto.projects`. */
  projectIds: string[];
}

export interface ReportListDto {
  /** Reports with a page of their own that this person may make now. */
  reports: ReportInfoDto[];
  /** Lists this person may export somewhere (US-070): keys of `LIST_EXPORTS`. */
  exports: string[];
  /** Every project named in a report above. */
  projects: { id: string; code: string; name: string }[];
  /** This person may make some report or export: the link to My reports is shown. */
  mayReport: boolean;
}

export interface ReportPreviewDto {
  document: ReportDocument;
  rows: number;
  limits: { pdf: number; xlsx: number };
  generatedAt: number;
}

export interface ReportRunDto {
  id: string;
  /** The first 8 characters of the id, as printed in the file. */
  reference: string;
  reportKey: string;
  format: ReportFormat;
  language: 'en' | 'ar';
  state: ReportRunState;
  failure: ReportFailure | null;
  /** `RMX-02-INS-0044`, for the report of a record. */
  recordReference: string | null;
  recordId: string | null;
  projects: { id: string; code: string; name: string }[];
  from: string | null;
  to: string | null;
  filters: Record<string, string>;
  rows: number | null;
  fileName: string | null;
  sizeBytes: number | null;
  /** After 12 months the file is removed and the entry stays (O-341). */
  fileRemoved: boolean;
  createdAt: number;
  finishedAt: number | null;
}

export interface ReportRunPageDto {
  items: ReportRunDto[];
  nextBefore: string | null;
}

export function reportReference(runId: string): string {
  return runId.slice(0, 8);
}
