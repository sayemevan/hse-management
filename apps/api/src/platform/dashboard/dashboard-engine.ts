import {
  addIsoDays,
  type DashboardFigure,
  type DashboardItemKind,
  DASHBOARD_LIMITS,
  type DashboardModule,
  type DashboardText,
  type UpcomingLineDto,
  zonedDayStart,
  zonedIsoDate,
} from '@hse/shared';
import { and, eq, type SQL, sql, type SQLWrapper } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';

import { countIf } from '../../database/count-if';
import type { Database } from '../../database/client';
import { acrossProjects, inJson, type SearchViewer } from '../search';

/** What every source gets (T-171). The projects are chosen before: never archived ones. */
export interface DashboardInput {
  db: Database;
  viewer: SearchViewer;
  projectIds: readonly string[];
  now: number;
  /** Today in the company time zone; days and months are cut there (T-174). */
  today: string;
  timeZone: string;
}

type Row = Record<string, unknown>;

/**
 * One statement and how to read its rows. In a D1 batch, columns with the same name become one and
 * shift the rest: a statement over two tables gives such columns their own name with `.as()`.
 */
export interface DashboardPart<T> {
  statement: { all: () => Promise<unknown[]> };
  read: (rows: Row[]) => T;
}

export interface ProjectFigures {
  projectId: string;
  values: Partial<Record<DashboardFigure, number>>;
}

/** Something waiting for the reader, before the project's code and name are known. */
export interface WaitingItem {
  id: string;
  projectId: string;
  reference: (projectCode: string) => string;
  title: DashboardText;
  dueOn: string | null;
  at: number | null;
  /** The address inside the project. */
  path: string;
}
export interface Waiting {
  kind: DashboardItemKind;
  items: WaitingItem[];
  total: number;
}

export type UpcomingHit = Omit<UpcomingLineDto, 'reference' | 'href'> & {
  reference: ((projectCode: string) => string) | string | null;
  /** The address inside the project, or the whole address when it starts with '/'. */
  path: string;
};

export interface MonthRange {
  months: string[];
  /** The first instant of every month, and the end of the last one. */
  starts: number[];
  end: number;
}
/** Counts per series, in the order of the months. */
export type MonthlyCounts = Record<string, number[]>;

/** T-171: what a module registers. Every part uses the module's own list conditions. */
export interface DashboardSource {
  module: DashboardModule;
  /** Who gets this module's figures, lines and charts in a project: the right to open its list. */
  permission: string;
  figures?: (input: DashboardInput) => DashboardPart<ProjectFigures[]> | null;
  /** The next days of the projects, at most `DASHBOARD_LIMITS.upcoming` lines each. */
  upcoming?: (input: DashboardInput) => (DashboardPart<UpcomingHit[]> | null)[];
  /** What waits for this person. */
  waiting?: (input: DashboardInput) => (DashboardPart<Waiting> | null)[];
  monthly?: (input: DashboardInput, range: MonthRange) => DashboardPart<MonthlyCounts> | null;
}

const sources = new Map<DashboardModule, DashboardSource>();

/** Called by a module's `index.ts`. */
export function registerDashboardSource(source: DashboardSource): void {
  sources.set(source.module, source);
}
export function dashboardSourceOf(module: DashboardModule): DashboardSource | undefined {
  return sources.get(module);
}
export function dashboardSources(): DashboardSource[] {
  return [...sources.values()];
}

/** One question to a source: `use` gets the answer when it could be read. */
export interface Ask<M extends string = DashboardModule> {
  module: M;
  build: () => DashboardPart<unknown> | null;
  use: (value: unknown) => void;
}
export function ask<T, M extends string = DashboardModule>(
  module: M,
  build: () => DashboardPart<T> | null,
  use: (value: T) => void,
): Ask<M> {
  return { module, build, use: use as (value: unknown) => void };
}

/**
 * All statements go in one D1 batch. If it fails, they run one by one: the others still answer,
 * and the modules that failed are returned.
 */
export async function runDashboard<M extends string = DashboardModule>(
  db: Database,
  asks: readonly Ask<M>[],
  onError: (module: M, error: unknown) => void,
): Promise<M[]> {
  const unavailable = new Set<M>();
  const failed = (module: M, error: unknown) => {
    onError(module, error);
    unavailable.add(module);
  };
  const prepared = asks.flatMap(({ module, build, use }) => {
    try {
      const part = build();
      return part ? [{ module, use, part }] : [];
    } catch (error) {
      failed(module, error);
      return [];
    }
  });
  const [first, ...rest] = prepared.map(({ part }) => part.statement as unknown as BatchItem<'sqlite'>);
  if (!first) return [...unavailable];
  let results: unknown[] | null = null;
  try {
    results = (await db.batch([first, ...rest])) as unknown[];
  } catch {
    // One bad statement fails the whole batch: below, each on its own.
  }
  await Promise.all(
    prepared.map(async ({ module, use, part }, index) => {
      try {
        use(part.read((results ? results[index] : await part.statement.all()) as Row[]));
      } catch (error) {
        failed(module, error);
      }
    }),
  );
  return [...unavailable];
}

// ---- Helpers for the sources -------------------------------------------------------------------

/**
 * The rows of the chosen projects this reader sees in a list: `permission` opens the list,
 * `visibility` is the module's own rule (undefined = every row). Null = nothing.
 */
export function seenRows(
  input: Pick<DashboardInput, 'viewer' | 'projectIds'>,
  projectId: SQLWrapper,
  permission: string,
  visibility?: (granted: ReadonlySet<string>) => SQL | undefined,
): SQL | null {
  if (input.projectIds.length === 0) return null;
  const seen = acrossProjects(
    input.viewer,
    projectId,
    (granted) => granted.has(permission) && (visibility?.(granted) ?? true),
  );
  return seen && sql`(${inJson(projectId, input.projectIds)} and ${seen})`;
}

/**
 * The usual figures statement: one table with a project column, one pass, grouped by project.
 * `counted` leaves out voided and cancelled rows. The figures may not name the table's columns
 * inside a subquery: Drizzle writes them without the table's name in the list of a single table.
 */
export function figuresOf(
  input: DashboardInput,
  table: SQLiteTable,
  columns: { companyId: SQLiteColumn; projectId: SQLiteColumn },
  seen: SQL | null,
  figures: Partial<Record<DashboardFigure, SQL | undefined>>,
  counted?: SQL,
): DashboardPart<ProjectFigures[]> | null {
  if (!seen) return null;
  const names = Object.keys(figures) as DashboardFigure[];
  return {
    statement: input.db
      .select({
        projectId: sql<string>`${columns.projectId}`.as('project'),
        ...Object.fromEntries(names.map((name) => [name, countIf(figures[name]).as(`n_${name}`)])),
      })
      .from(table)
      .where(and(eq(columns.companyId, input.viewer.companyId), seen, counted))
      .groupBy(columns.projectId),
    read: (rows) => rows.map((row) => figuresRow(row, names)),
  };
}

export function figuresRow(row: Row, names: readonly DashboardFigure[]): ProjectFigures {
  return {
    projectId: String(row.projectId),
    values: Object.fromEntries(names.map((name) => [name, Number(row[name] ?? 0)])),
  };
}

/** The total beside the first rows, in the same statement. */
export const totalOfAll = () => sql<number>`count(*) over ()`.as('total');

/** Reads a waiting statement whose rows carry `total`. */
export function waitingOf(
  kind: DashboardItemKind,
  statement: DashboardPart<unknown>['statement'],
  item: (row: Row) => WaitingItem,
): DashboardPart<Waiting> {
  return {
    statement,
    read: (rows) => ({ kind, items: rows.map(item), total: Number(rows[0]?.total ?? 0) }),
  };
}

export const WAITING_LIMIT = DASHBOARD_LIMITS.items;

/** `RMX-02-ACT-0007`. */
export const numbered = (code: string, number: unknown) => (projectCode: string) =>
  `${projectCode}-${code}-${String(number).padStart(4, '0')}`;

/** The same text for both languages: what people typed. */
export const typed = (value: unknown): DashboardText => ({
  en: value as string | null,
  ar: value as string | null,
});

/** The days of "Coming up": today and the days after it, `DASHBOARD_LIMITS.upcomingDays` in all. */
export function upcomingDays(input: DashboardInput): { first: string; last: string; end: number } {
  const after = addIsoDays(input.today, DASHBOARD_LIMITS.upcomingDays);
  return { first: input.today, last: addIsoDays(after, -1), end: zonedDayStart(after, input.timeZone) };
}

export const dayOf = (input: DashboardInput, instant: number) => zonedIsoDate(instant, input.timeZone);

/** The last months up to today's, cut at midnight in the company time zone (T-174). */
export function monthRange(today: string, count: number, timeZone: string): MonthRange {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  const name = (offset: number) =>
    new Date(Date.UTC(year, month + offset, 1)).toISOString().slice(0, 7);
  const months = Array.from({ length: count }, (_, index) => name(index - count + 1));
  return {
    months,
    starts: months.map((value) => zonedDayStart(`${value}-01`, timeZone)),
    end: zonedDayStart(`${name(1)}-01`, timeZone),
  };
}

/** The position of an instant's month in the range. */
export function monthIndex(column: SQLWrapper, range: MonthRange): SQL<number> {
  const later = range.starts.slice(1);
  if (later.length === 0) return sql<number>`0`;
  const steps = later.map((start, index) => sql`when ${column} < ${start} then ${sql.raw(String(index))}`);
  return sql<number>`case ${sql.join(steps, sql` `)} else ${sql.raw(String(later.length))} end`;
}
export function inRange(column: SQLWrapper, range: MonthRange): SQL {
  return sql`(${column} >= ${range.starts[0] ?? 0} and ${column} < ${range.end})`;
}

/** Rows `{ series, month, n }` as one list per series. */
export function monthlyCounts(
  rows: readonly Row[],
  keys: readonly string[],
  range: MonthRange,
): MonthlyCounts {
  const counts: MonthlyCounts = Object.fromEntries(keys.map((key) => [key, range.months.map(() => 0)]));
  for (const row of rows) {
    const list = counts[String(row.series)];
    if (list) list[Number(row.month)] = Number(row.n);
  }
  return counts;
}
