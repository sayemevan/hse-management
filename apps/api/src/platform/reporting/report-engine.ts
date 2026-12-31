import type {
  ReportDocument,
  ReportFormat,
  ReportScope,
} from '@hse/shared';
import type { z } from 'zod';

import type { TenantCompany } from '../../core/context/tenant';
import type { Database } from '../../database/client';
import type { Statement } from '../../database/unit-of-work';
import type { SearchViewer } from '../search';

/** Who asks, in which language, and where the module reads. */
export interface ReportContext {
  db: Database;
  /** Only for modules whose services need it; the engine itself reads the photos. */
  bucket: R2Bucket;
  company: TenantCompany;
  userId: string;
  language: 'en' | 'ar';
  clock: () => number;
}

export interface ReportProject {
  id: string;
  code: string;
  name: string;
}

export interface ReportInput<F> extends ReportContext {
  /** For `acrossProjects`: the permissions as they are now (T-165). */
  viewer: SearchViewer;
  /** The projects covered, each allowed to this person; empty when it covers the whole company. */
  projects: readonly ReportProject[];
  /** The first and last day (company time zone); both are today in a report without a period. */
  from: string;
  to: string;
  filters: F;
}

interface Common {
  /** `<module>.<report>`. */
  key: string;
  formats: readonly ReportFormat[];
}

/**
 * T-164: a report about many records. The module's own permission stands beside
 * `projects.reports.create` (per project) or `reports.workforce.create` (company).
 */
export interface ListReport<F = unknown> extends Common {
  scope: Exclude<ReportScope, 'record'>;
  permission: string;
  /** `both`: what the whole company needs beside `reports.workforce.create`. */
  companyPermission?: string;
  /** The list of one project: never made for several (US-070). */
  oneProject?: boolean;
  /** False: it shows how things are now. */
  period?: false;
  /** The module's filters; unknown names are refused. */
  filters: z.ZodType<F>;
  /** An export of a list isn't a page of its own on the Reports screen (US-070). */
  listOnly?: boolean;
  /** Rows of a register, before anything is built. A summary is bounded by its groups. */
  count?: (input: ReportInput<F>) => Promise<number>;
  /**
   * Company permissions that this content depends on beside those above (medical dates). They are
   * kept with the run, named in the audit log, and needed again to build and to download it.
   */
  needs?: (input: ReportInput<F>) => string[];
  /** Tables read 1,000 rows at a time by id, never with OFFSET. */
  build: (input: ReportInput<F>) => Promise<ReportDocument>;
}

/** O-349: the report of one record. */
export interface RecordReport extends Common {
  scope: 'record';
  /** The module's `.view` in the project; seeing one record without it isn't enough. */
  permission: string;
  /**
   * Opens the record as its page does and answers where it belongs. Throws 404 when this person
   * can't open it, 409 when it has no report yet.
   */
  locate: (
    context: ReportContext,
    recordId: string,
  ) => Promise<{ projectId: string; reference: string }>;
  build: (context: ReportContext, recordId: string) => Promise<ReportDocument>;
  /** An entry in the record's own history when its PDF is asked for. */
  history?: (context: ReportContext, recordId: string) => Promise<Statement[]>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each report has its own filters
export type ReportDefinition = ListReport<any> | RecordReport;

const definitions = new Map<string, ReportDefinition>();

/** A new report needs one definition in its module and no change here. */
export function registerReport(definition: ReportDefinition): void {
  if (!/^[a-z_]+\.[a-z_]+$/.test(definition.key))
    throw new Error(`Invalid report key: ${definition.key}`);
  if (definitions.has(definition.key)) throw new Error(`Duplicate report: ${definition.key}`);
  definitions.set(definition.key, definition);
}

export function reportDefinition(key: string): ReportDefinition | undefined {
  return definitions.get(key);
}

export function reportDefinitions(): ReportDefinition[] {
  return [...definitions.values()];
}
