import {
  nextIsoDate,
  type ReportBlock,
  type ReportColumn,
  type ReportColumnType,
  type ReportDocument,
  reportLabel,
  type ReportLabelGroup,
  reportList,
  reportText,
  type ReportTextKey,
  type ReportValue,
  zonedDayStart,
  zonedIsoDate,
} from '@hse/shared';
import { gt, or, eq, type SQL, sql, type SQLWrapper } from 'drizzle-orm';

import { inJson, type SearchViewer } from '../search';
import type { ReportInput, ReportProject } from './report-engine';
import { reportWords } from './record-report';

/** Rows read at a time (PLT-45): the next page starts after the last id, never with OFFSET. */
const PAGE = 1_000;
/** D1 accepts one value of up to 2 MB: ids go in groups. */
const IDS = 5_000;

/**
 * Every row of a statement that is ordered by `id` and asks for `limit` rows after `after`. The
 * counts of a report are made from these rows, so that all its blocks agree with each other.
 */
export async function allRows<T extends { id: string }>(
  id: SQLWrapper,
  page: (after: SQL | undefined, limit: number) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const last = rows.at(-1);
    const next = await page(last && gt(id, last.id), PAGE);
    rows.push(...next);
    if (next.length < PAGE) return rows;
  }
}

/** The answers for many ids, asked in groups. */
export async function forIds<T>(
  ids: Iterable<string | null>,
  read: (group: string[]) => Promise<T[]>,
): Promise<T[]> {
  const unique = [...new Set(ids)].filter((id) => id !== null);
  const groups = Array.from({ length: Math.ceil(unique.length / IDS) }, (_, index) =>
    unique.slice(index * IDS, (index + 1) * IDS),
  );
  return (await Promise.all(groups.map(read))).flat();
}

/** The chosen projects, as every row and figure of a report is limited to them (T-165). */
export const projectsOf = (input: Pick<ReportInput<unknown>, 'viewer' | 'projects'>) => ({
  viewer: input.viewer,
  projectIds: input.projects.map(({ id }) => id),
});

/** O-337: the covered projects where this person also holds `permission`. */
export function managedProjects(
  input: { viewer: SearchViewer; projects: readonly ReportProject[] },
  permission: string,
): ReportProject[] {
  const groups = input.viewer.groups.filter(({ granted }) => granted.has(permission));
  return input.projects.filter(({ id }) =>
    groups.some(({ projectIds }) => projectIds === null || projectIds.includes(id)),
  );
}

/** Values of a filter that takes several: `high,critical`. */
export const chosen = (value: string | undefined): string[] => value?.split(',') ?? [];

/** A filter with several values as a condition; nothing chosen = every row. */
export function isOneOf(column: SQLWrapper, value: string | undefined): SQL | undefined {
  return value ? inJson(column, chosen(value)) : undefined;
}

/** A place and everything inside it, as the lists filter (US-080). */
export function inPlace(
  table: { areaId: SQLWrapper; locationId: SQLWrapper; workZoneId: SQLWrapper },
  place: string | undefined,
): SQL | undefined {
  return place
    ? or(
        eq(table.areaId, place),
        eq(table.locationId, place),
        eq(table.workZoneId, place),
      )
    : undefined;
}

/** The instants of the period: its first midnight and the one after its last day (T-174). */
export function periodInstants(input: ReportInput<unknown>): { start: number; end: number } {
  const { timeZone } = input.company;
  return {
    start: zonedDayStart(input.from, timeZone),
    end: zonedDayStart(nextIsoDate(input.to), timeZone),
  };
}
export function duringPeriod(column: SQLWrapper, input: ReportInput<unknown>): SQL {
  const { start, end } = periodInstants(input);
  return sql`(${column} >= ${start} and ${column} < ${end})`;
}

/** The months of the period, for a chart: months without records stay as zero. */
export class ReportMonths {
  readonly labels: string[];
  private readonly names: string[] = [];
  private readonly ends: number[];

  constructor(input: ReportInput<unknown>) {
    let [year = 0, month = 0] = input.from.split('-').map(Number);
    const last = input.to.slice(0, 7);
    for (;;) {
      const name = `${String(year)}-${String(month).padStart(2, '0')}`;
      this.names.push(name);
      if (name >= last) break;
      [year, month] = month === 12 ? [year + 1, 1] : [year, month + 1];
    }
    const tag = `${input.language === 'ar' ? 'ar' : 'en-GB'}-u-ca-gregory-nu-latn`;
    const format = new Intl.DateTimeFormat(tag, { timeZone: 'UTC', month: 'short', year: 'numeric' });
    this.labels = this.names.map((name) => format.format(new Date(`${name}-01T00:00:00Z`)));
    this.ends = this.names
      .slice(1)
      .map((name) => zonedDayStart(`${name}-01`, input.company.timeZone));
  }

  /** Counts per month of days (`YYYY-MM-DD`) or instants. */
  count(values: readonly (string | number)[]): number[] {
    const counts = this.names.map(() => 0);
    for (const value of values) {
      const index =
        typeof value === 'string'
          ? this.names.indexOf(value.slice(0, 7))
          : this.ends.filter((end) => value >= end).length;
      if (index >= 0) counts[index] = (counts[index] ?? 0) + 1;
    }
    return counts;
  }
}

export const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

export function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : mean(sorted.slice(Math.max(0, middle - 1), middle + 1));
}

/** Null ("—") when there is nothing to divide by; never 0 %. */
export const percent = (part: number, whole: number): number | null =>
  whole === 0 ? null : (part / whole) * 100;

export const daysFrom = (from: Date, to: Date): number =>
  (to.getTime() - from.getTime()) / 86_400_000;

export const round = (value: number | null, digits = 1): number | null =>
  value === null ? null : Number(value.toFixed(digits));

export function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** `RMX-02-INS-0044`. */
export const referenceOf = (projectCode: string, code: string, number: number): string =>
  `${projectCode}-${code}-${String(number).padStart(4, '0')}`;

type FilterLine = { label: string; value: string };

/** What every list report writes the same way. */
export function listWords(input: ReportInput<unknown>) {
  const { language } = input;
  const words = reportWords(input);
  const { say } = words;
  const label = (group: ReportLabelGroup, value: string) => reportLabel(group, value, language);
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
  return {
    ...words,
    label,
    /** The day of an instant, in the company time zone. */
    day: (at: Date) => zonedIsoDate(at.getTime(), input.company.timeZone),
    byName: (a: string, b: string) => collator.compare(a, b),
    column: (
      key: ReportTextKey,
      type: ReportColumnType = 'text',
      weight?: number,
    ): ReportColumn => ({
      key,
      label: say(key),
      type,
      ...(weight === undefined ? {} : { weight }),
    }),
    figure: (key: ReportTextKey, value: ReportValue, type: ReportColumnType = 'number') => ({
      label: say(key),
      value,
      type,
    }),
    /** `Completion rate: … (41 of 48).` */
    rate: (definition: ReportTextKey, part: number, whole: number) =>
      say('rate', { definition: say(definition), part, whole }),
    /** One filter in words; null when it isn't used. A value that is gone is said, not hidden. */
    filter: (key: ReportTextKey, value: string | null | undefined, used = true): FilterLine | null =>
      used ? { label: say(key), value: value ?? say('notAvailable') } : null,
    /** A filter with values from a fixed list. */
    filterOf: (
      key: ReportTextKey,
      group: ReportLabelGroup,
      value: string | undefined,
    ): FilterLine | null =>
      value
        ? {
            label: say(key),
            value: reportList(chosen(value).map((part) => label(group, part)), language),
          }
        : null,
    /** "This table names people. It covers only …" */
    peopleNote: (projects: readonly ReportProject[]) =>
      projects.length === input.projects.length
        ? []
        : [
            {
              kind: 'text',
              tone: 'note',
              text: say('perProjectNote', {
                projects: reportList(projects.map(({ code }) => code), language),
              }),
            } satisfies ReportBlock,
          ],
    document(
      title: ReportTextKey,
      filters: readonly (FilterLine | null)[],
      blocks: ReportBlock[],
      /** False: every matching record of now, whatever the period. */
      period = true,
    ): ReportDocument {
      return {
        title: say(title),
        reference: null,
        status: null,
        everyPage: [],
        projects: input.projects.map(({ code, name }) => ({ code, name })),
        period: period ? { from: input.from, to: input.to } : null,
        filters: filters.filter((line) => line !== null),
        blocks,
      };
    },
    /** `[text]` for the first lines of a report. */
    note: (key: ReportTextKey, values?: Record<string, string | number>): ReportBlock => ({
      kind: 'text',
      text: reportText(key, language, values),
    }),
  };
}

