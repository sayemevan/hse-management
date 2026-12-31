import {
  COMPANY_EXPORT_PERMISSIONS,
  LIST_EXPORTS,
  type ListExportFilters,
  type ListExportKey,
  PROJECT_EXPORT_PERMISSIONS,
  REPORT_LIMITS,
  type ReportColumn,
  reportDay,
  type ReportTextKey,
  type ReportValue,
} from '@hse/shared';
import type { SQL } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { z } from 'zod';

import type { TenantCompany } from '../../core/context/tenant';
import type { SearchViewer } from '../search';
import { forIds, listWords } from './list-report';
import type { ListReport, ReportInput } from './report-engine';

/** Who looks at the list of one project, and when. */
export interface ListReader {
  company: Pick<TenantCompany, 'id' | 'timeZone'>;
  projectId: string;
  userId: string;
  /** The permissions in this project. */
  granted: ReadonlySet<string>;
  today: string;
  now: number;
}

/** US-070: which rows a list has and in which order; the screen and the file both use it. */
export interface ListRows {
  where: SQL | undefined;
  order: SQL[];
}

/** Everything this person may do in a project: a project may stand in several groups. */
export function grantedIn(viewer: SearchViewer, projectId: string): ReadonlySet<string> {
  return new Set(
    viewer.groups
      .filter(({ projectIds }) => projectIds === null || projectIds.includes(projectId))
      .flatMap(({ granted }) => [...granted]),
  );
}

export function listReader(input: ReportInput<unknown>): ListReader {
  const projectId = input.projects[0]?.id ?? '';
  return {
    company: input.company,
    projectId,
    userId: input.userId,
    granted: grantedIn(input.viewer, projectId),
    today: input.viewer.today,
    now: input.clock(),
  };
}

/** The rows of these ids, read in groups, in the order of the ids. */
export async function inOrder<T extends { id: string }>(
  ids: readonly string[],
  read: (group: string[]) => Promise<T[]>,
): Promise<T[]> {
  const found = new Map((await forIds(ids, read)).map((row) => [row.id, row]));
  return ids.flatMap((id) => found.get(id) ?? []);
}

/** The words every export uses for its filters. */
export function exportWords(input: ReportInput<unknown>) {
  const words = listWords(input);
  const { say, filter } = words;
  const day = (value: string) => reportDay(value, input.language);
  return {
    ...words,
    /** `Only mine: Yes`; nothing when it is off. */
    on: (key: ReportTextKey, used: boolean | undefined) => filter(key, say('yes'), used === true),
    /** What was typed; nothing when it is empty. */
    typed: (key: ReportTextKey, value: string | undefined) => filter(key, value, Boolean(value)),
    days: (key: ReportTextKey, from: string | undefined, to: string | undefined) => {
      const dates =
        from && to
          ? say('datesBetween', { from: day(from), to: day(to) })
          : from
            ? say('datesFrom', { from: day(from) })
            : to
              ? say('datesTo', { to: day(to) })
              : null;
      return filter(key, dates, dates !== null);
    },
  };
}

export interface ExportTable {
  columns: ReportColumn[];
  rows: ReportValue[][];
}

type ExportInput<K extends ListExportKey> = ReportInput<ListExportFilters<K>>;

interface Spec<K extends ListExportKey> {
  title: ReportTextKey;
  table: SQLiteTable;
  id: SQLiteColumn;
  /** The same rows as the list. */
  rows: (input: ExportInput<K>) => ListRows | Promise<ListRows>;
  filters: (
    input: ExportInput<K>,
  ) => Promise<readonly ({ label: string; value: string } | null)[]>;
  /** The cells of these records, in this order. */
  cells: (input: ExportInput<K>, ids: readonly string[]) => Promise<ExportTable>;
  needs?: (input: ExportInput<K>) => string[];
}

/**
 * US-070: an Excel file of a list, for lists of one project and of the company. The ids are read in
 * the list's own order first, then the cells in groups.
 */
export function listExport<K extends ListExportKey>(
  key: K,
  spec: Spec<K>,
): ListReport<ListExportFilters<K>> {
  const company = (COMPANY_EXPORT_PERMISSIONS as Partial<Record<string, string>>)[key];
  const project = (PROJECT_EXPORT_PERMISSIONS as Partial<Record<string, string>>)[key];
  return {
    key,
    listOnly: true,
    scope: company ? 'company' : 'projects',
    permission: company ?? project ?? 'projects.view',
    ...(project ? { oneProject: true } : {}),
    period: false,
    formats: ['xlsx'],
    filters: LIST_EXPORTS[key] as unknown as z.ZodType<ListExportFilters<K>>,
    ...(spec.needs ? { needs: spec.needs } : {}),
    count: async (input) => {
      const { where } = await spec.rows(input);
      const row = await input.db
        .select({ n: sql<number>`count(*)` })
        .from(spec.table)
        .where(where)
        .get();
      return row?.n ?? 0;
    },
    build: async (input) => {
      const words = listWords(input);
      const { where, order } = await spec.rows(input);
      const found = (await input.db
        .select({ id: spec.id })
        .from(spec.table)
        .where(where)
        .orderBy(...order)
        // One more than a file may have: the engine then refuses instead of cutting.
        .limit(REPORT_LIMITS.xlsxRows + 1)
        .all()) as { id: string }[];
      const [{ columns, rows }, filters] = await Promise.all([
        spec.cells(
          input,
          found.map(({ id }) => id),
        ),
        spec.filters(input),
      ]);
      const document = words.document(
        spec.title,
        filters,
        [
          {
            kind: 'table',
            title: words.say(spec.title),
            columns,
            rows,
            empty: words.say('noRecords'),
          },
        ],
        false,
      );
      // The projects of the projects list are its rows.
      return key === 'projects.list'
        ? { ...document, projects: [], covers: words.say('ownProjects') }
        : document;
    },
  };
}
