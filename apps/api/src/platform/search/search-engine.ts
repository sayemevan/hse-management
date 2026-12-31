import {
  normalizeSearchText,
  SEARCH_NUMBER_CODES,
  SEARCH_TYPE_FILTERS,
  type SearchFilter,
  type SearchResultDto,
  type SearchType,
} from '@hse/shared';
import { and, desc, eq, inArray, or, type SQL, sql, type SQLWrapper } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';

import type { Database } from '../../database/client';
import { searchCondition } from './search-condition';

/** Who searches: every permission in the company, projects with the same roles together. */
export interface SearchViewer {
  userId: string;
  companyId: string;
  company: ReadonlySet<string>;
  companyRoles: readonly string[];
  groups: readonly {
    /** Null = every project of the company. */
    projectIds: readonly string[] | null;
    roles: readonly string[];
    granted: ReadonlySet<string>;
  }[];
  /** Today in the company time zone. */
  today: string;
}

/** The common filters of US-080, already checked. */
export interface SearchFilters {
  projectIds: readonly string[];
  /** The statuses to keep, per type; undefined = any. */
  statusesOf: (type: SearchType) => readonly string[] | undefined;
  from?: { day: string; instant: Date };
  /** The day after the last one, as an instant. */
  to?: { day: string; end: Date };
  person?: string;
  used: readonly SearchFilter[];
}

export interface SearchInput {
  viewer: SearchViewer;
  text: string;
  /** T-161: a record number, with the type code and the project when they were typed. */
  number: { code: string | null; number: number; projectId: string | null | undefined } | null;
  filters: SearchFilters;
  limit: number;
  offset: number;
}

type SourceRow = Record<string, unknown>;

/**
 * T-158: what a module registers. The engine writes the statement; the module gives its table,
 * **its own visibility condition** (the one its list uses) and the mapping to a result.
 */
export interface SearchSource {
  type: SearchType;
  table: SQLiteTable;
  id: SQLiteColumn;
  companyId: SQLiteColumn;
  searchKey: SQLiteColumn;
  updatedAt: SQLiteColumn;
  /** Null for a type that isn't kept per project. */
  projectId: SQLiteColumn | null;
  /** The record number of `SEARCH_NUMBER_CODES`. */
  number?: SQLiteColumn;
  /** A code people type in full instead of a number, normalised: asset code, employee ID. */
  code?: SQLWrapper;
  status?: SQLiteColumn;
  /** The main date (US-080); `day` = an ISO date, `instant` = milliseconds. */
  date?: { column: SQLWrapper; kind: 'day' | 'instant' };
  person?: SQLWrapper;
  /** The rows this person may see, or null for none at all. */
  visible: (viewer: SearchViewer) => SQL | null;
  /** Rows a text finds, on top of `visible` (the current revision of an assessment, say). */
  current?: SQL;
  /** Rows a number finds, when several share one (revisions of an assessment). */
  numbered?: SQL;
  /** Voided, cancelled, retired …: found only by the exact number, and marked. */
  ended?: { condition: SQL; as: SQL };
  /** How the project filter applies when there is no project column (equipment). */
  inProjects?: (projectIds: readonly string[], viewer: SearchViewer) => SQL;
  /** More columns for `toResult`. */
  select: (viewer: SearchViewer) => Record<string, SQLWrapper>;
  toResult: (
    row: SourceRow,
  ) => Pick<SearchResultDto, 'title' | 'detail'> &
    Partial<Pick<SearchResultDto, 'status' | 'projectId'>> & {
      /** Left out: `{project code}-{type code}-{0001}` from the number. */
      reference?: string | ((projectCode: string) => string);
      /** The address inside the project, or the whole address when it starts with '/'. */
      path: string;
    };
}

/** One result before the project's code and name are known. */
export interface SearchHit {
  type: SearchType;
  id: string;
  projectId: string | null;
  number: number | null;
  exact: boolean;
  /** The whole number was typed: with the project code, or `DOC-0007` for the company library. */
  full: boolean;
  ended: SearchResultDto['ended'];
  updatedAt: number;
  result: ReturnType<SearchSource['toResult']>;
}

const sources = new Map<SearchType, SearchSource>();

/** Called by a module's `index.ts`. */
export function registerSearchSource(source: SearchSource): void {
  sources.set(source.type, source);
}

export function searchSourceOf(type: SearchType): SearchSource | undefined {
  return sources.get(type);
}

export function inJson(column: SQLWrapper, ids: readonly string[]): SQL {
  return sql`${column} in (select value from json_each(${JSON.stringify(ids)}))`;
}

/**
 * A module's per-project rule across all of the reader's projects: `rule` gets the permissions of
 * each group and answers a condition, `true` for every row or `false` for none. Null = no row.
 */
export function acrossProjects(
  viewer: SearchViewer,
  projectId: SQLWrapper,
  rule: (granted: ReadonlySet<string>) => SQL | boolean,
): SQL | null {
  const parts = viewer.groups.flatMap((group) => {
    const allowed = rule(group.granted);
    if (allowed === false) return [];
    const inGroup = group.projectIds ? inJson(projectId, group.projectIds) : sql`1`;
    return [allowed === true ? inGroup : sql`(${inGroup} and ${allowed})`];
  });
  return parts.length > 0 ? (or(...parts) ?? null) : null;
}

/** The filter in use that this type doesn't have: the type is left out (US-080). */
export function missingFilter(type: SearchType, filters: SearchFilters): SearchFilter | null {
  return filters.used.find((filter) => !SEARCH_TYPE_FILTERS[type].includes(filter)) ?? null;
}

function numberCondition(source: SearchSource, input: SearchInput): SQL | undefined {
  const { number, text } = input;
  const key = normalizeSearchText(text);
  const conditions: (SQL | undefined)[] = [];
  if (source.code && key) conditions.push(sql`${source.code} = ${key}`);
  if (
    source.number &&
    number &&
    (number.code === null || number.code === SEARCH_NUMBER_CODES[source.type])
  ) {
    const byNumber = eq(source.number, number.number);
    if (number.projectId === undefined) conditions.push(byNumber);
    else if (number.projectId && source.projectId)
      conditions.push(and(byNumber, eq(source.projectId, number.projectId)));
  }
  const found = or(...conditions);
  return found && source.numbered ? and(found, source.numbered) : found;
}

function statementOf(db: Database, source: SearchSource, input: SearchInput) {
  const { viewer, filters, text } = input;
  const visible = source.visible(viewer);
  if (!visible) return null;
  const byNumber = numberCondition(source, input);
  const byText = searchCondition(source.searchKey, text);
  const notEnded = source.ended ? sql`not (${source.ended.condition})` : undefined;
  const listed = and(notEnded, source.current);
  const byWords = byText ? and(byText, listed) : text ? undefined : (listed ?? sql`1`);
  const matches = or(byNumber, byWords);
  if (!matches) return null;
  const statuses = filters.statusesOf(source.type);
  const date = source.date;
  const start = date && filters.from ? (date.kind === 'day' ? filters.from.day : filters.from.instant.getTime()) : null;
  const end = date && filters.to ? (date.kind === 'day' ? filters.to.day : filters.to.end.getTime()) : null;
  const exact = byNumber ? sql<number>`case when ${byNumber} then 1 else 0 end` : sql<number>`0`;
  const prefix = normalizeSearchText(text);
  return db
    .select({
      id: sql<string>`${source.id}`.as('hit_id'),
      projectId: (source.projectId ? sql<string | null>`${source.projectId}` : sql<null>`null`).as(
        'hit_project',
      ),
      number: (source.number ? sql<number | null>`${source.number}` : sql<null>`null`).as('hit_number'),
      exact: exact.as('hit_exact'),
      ended: (source.ended
        ? sql<SearchResultDto['ended']>`case when ${source.ended.condition} then ${source.ended.as} end`
        : sql<null>`null`
      ).as('hit_ended'),
      updatedAt: sql<number>`${source.updatedAt}`.as('hit_updated'),
      ...Object.fromEntries(
        Object.entries(source.select(viewer)).map(([name, value]) => [
          name,
          sql`${value}`.as(`x_${name}`),
        ]),
      ),
    })
    .from(source.table)
    .where(
      and(
        eq(source.companyId, viewer.companyId),
        visible,
        matches,
        filters.projectIds.length > 0
          ? source.inProjects
            ? source.inProjects(filters.projectIds, viewer)
            : source.projectId
              ? inJson(source.projectId, filters.projectIds)
              : undefined
          : undefined,
        statuses && source.status ? inArray(source.status, [...statuses]) : undefined,
        // Voided and cancelled records are neither open nor finished.
        statuses ? notEnded : undefined,
        date && start !== null ? sql`${date.column} >= ${start}` : undefined,
        date && end !== null
          ? date.kind === 'day'
            ? sql`${date.column} <= ${end}`
            : sql`${date.column} < ${end}`
          : undefined,
        filters.person && source.person ? sql`${source.person} = ${filters.person}` : undefined,
      ),
    )
    .orderBy(
      sql`hit_exact desc`,
      sql`hit_ended is not null`,
      prefix ? sql`case when instr(${source.searchKey}, ${prefix}) = 1 then 0 else 1 end` : sql`1`,
      desc(source.updatedAt),
      desc(source.id),
    )
    .limit(input.limit)
    .offset(input.offset);
}

function toHit(source: SearchSource, input: SearchInput, row: SourceRow): SearchHit {
  const projectId = (row.projectId as string | null) ?? null;
  const exact = row.exact === 1;
  const typed = input.number;
  return {
    type: source.type,
    id: String(row.id),
    projectId,
    number: (row.number as number | null) ?? null,
    exact,
    full:
      exact &&
      typed?.code != null &&
      row.number === typed.number &&
      (typed.projectId === undefined ? projectId === null : projectId === typed.projectId),
    ended: (row.ended as SearchResultDto['ended']) ?? null,
    updatedAt: Number(row.updatedAt),
    result: source.toResult(row),
  };
}

/**
 * One search for every module (Master Rules §8, PLT-44). All statements go in one D1 batch, which
 * counts as one query. If the batch fails, the sources run one by one: the others still answer.
 */
export async function runSearch(
  db: Database,
  types: readonly SearchType[],
  input: SearchInput,
  onError: (type: SearchType, error: unknown) => void,
): Promise<{ hits: Map<SearchType, SearchHit[]>; unavailable: SearchType[] }> {
  const hits = new Map<SearchType, SearchHit[]>();
  const unavailable: SearchType[] = [];
  const prepared: { source: SearchSource; statement: NonNullable<ReturnType<typeof statementOf>> }[] =
    [];
  for (const type of types) {
    const source = sources.get(type);
    if (!source) continue;
    try {
      const statement = statementOf(db, source, input);
      if (statement) prepared.push({ source, statement });
    } catch (error) {
      onError(type, error);
      unavailable.push(type);
    }
  }
  const [first, ...rest] = prepared.map(({ statement }) => statement as BatchItem<'sqlite'>);
  if (!first) return { hits, unavailable };
  const add = (source: SearchSource, rows: unknown) => {
    hits.set(
      source.type,
      (rows as SourceRow[]).map((row) => toHit(source, input, row)),
    );
  };
  try {
    const results = (await db.batch([first, ...rest])) as unknown[];
    prepared.forEach(({ source }, index) => {
      add(source, results[index]);
    });
  } catch {
    await Promise.all(
      prepared.map(async ({ source, statement }) => {
        try {
          add(source, await statement.all());
        } catch (error) {
          onError(source.type, error);
          unavailable.push(source.type);
        }
      }),
    );
  }
  return { hits, unavailable };
}

/** Records that global search knows: their visibility rule, reference and address (T-158). */
export const SEARCH_TYPE_OF: Partial<Record<string, SearchType>> = {
  action: 'action',
  inspection: 'inspection',
  safety_event: 'safety_event',
  risk_assessment: 'risk_assessment',
  permit: 'permit',
  toolbox_talk: 'toolbox_talk',
  document: 'document',
  equipment: 'equipment',
  waste_record: 'waste',
  emergency_drill: 'drill',
  workforce_member: 'workforce',
};

/** A record as this reader may see it now: its number or name, and where it opens. */
export interface DescribedRecord {
  projectId: string | null;
  reference: (projectCode: string | null) => string;
  path: string;
}

/**
 * PLT-47: the records behind entries of the audit log, by `{type}:{id}`. Uses each module's own
 * visibility condition, so a record the reader can't open is simply not in the answer.
 */
export async function describeRecords(
  db: Database,
  viewer: SearchViewer,
  wanted: readonly { type: SearchType; ids: readonly string[] }[],
): Promise<Map<string, DescribedRecord>> {
  const found = new Map<string, DescribedRecord>();
  await Promise.all(
    wanted.map(async ({ type, ids }) => {
      const source = sources.get(type);
      const visible = source?.visible(viewer);
      if (!source || !visible || ids.length === 0) return;
      const rows = (await db
        .select({
          id: sql<string>`${source.id}`.as('hit_id'),
          projectId: (source.projectId
            ? sql<string | null>`${source.projectId}`
            : sql<null>`null`
          ).as('hit_project'),
          number: (source.number ? sql<number | null>`${source.number}` : sql<null>`null`).as(
            'hit_number',
          ),
          ...Object.fromEntries(
            Object.entries(source.select(viewer)).map(([name, value]) => [
              name,
              sql`${value}`.as(`x_${name}`),
            ]),
          ),
        })
        .from(source.table)
        .where(and(eq(source.companyId, viewer.companyId), inJson(source.id, ids), visible))
        .all()) as SourceRow[];
      for (const row of rows) {
        const result = source.toResult(row);
        const number = row.number as number | null;
        found.set(`${type}:${String(row.id)}`, {
          projectId: result.projectId ?? (row.projectId as string | null),
          path: result.path,
          reference: (code) => {
            if (typeof result.reference === 'string') return result.reference;
            if (result.reference) return result.reference(code ?? '');
            const own = SEARCH_NUMBER_CODES[type];
            if (number === null || !own) return result.title.en ?? result.title.ar ?? '';
            return [code, own, String(number).padStart(4, '0')].filter(Boolean).join('-');
          },
        });
      }
    }),
  );
  return found;
}
