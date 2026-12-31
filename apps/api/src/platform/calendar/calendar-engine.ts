import {
  CALENDAR_KINDS,
  CALENDAR_TYPES,
  type CalendarEntryDto,
  type CalendarKind,
  type CalendarState,
  type CalendarType,
  daysBetween,
  addIsoDays,
  nextIsoDate,
  zonedDayStart,
} from '@hse/shared';
import { and, type SQL, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import { type Ask, ask, type DashboardPart } from '../dashboard';
import { inJson, type SearchViewer } from '../search';

/** One day of the company time zone: 23, 24 or 25 hours (T-189). */
interface Day {
  date: string;
  start: number;
  /** The first instant of the next day. */
  end: number;
}

/** What every source gets. */
export interface CalendarInput {
  db: Database;
  viewer: SearchViewer;
  /** The projects the reader may open, or the one chosen; never an archived one. */
  projectIds: readonly string[];
  /** One project was chosen: nothing of the company itself. */
  oneProject: boolean;
  /** Only what is the reader's own. */
  mine: boolean;
  /** The worker this reader is, if any (O-85). */
  ownMemberId: string | null;
  now: number;
  today: string;
  days: readonly Day[];
}

type Row = Record<string, unknown>;

type EntryFacts = Pick<CalendarEntryDto, 'title'> &
  Partial<Pick<CalendarEntryDto, 'record' | 'state'>> & {
    reference: ((projectCode: string) => string) | string | null;
    /** The address inside the project, or the whole address when it starts with '/'. */
    path: string;
  };
export type CalendarHit = Omit<CalendarEntryDto, 'project' | 'href' | 'reference'> &
  Pick<EntryFacts, 'reference' | 'path'> & { projectId: string | null };

/**
 * T-187: the records of one kind. The numbers of a month and the entries of a day are both made
 * from it, so they always agree.
 */
export interface CalendarRows {
  /** The table, with its joins. */
  from: SQL;
  /** The module's own visibility, and what the calendar leaves out. */
  where: (SQL | undefined)[];
  /** A calendar day, with its time if it has one, or a stretch of time. */
  on: { day: SQL; at?: SQL; until?: SQL } | { starts: SQL; ends: SQL };
  id: SQL;
  projectId: SQL;
  /** Among entries of the same time. */
  order: SQL;
  select?: Record<string, SQL>;
  read: (row: Row) => EntryFacts;
}

export interface CalendarSource {
  kind: CalendarKind;
  /** Null: nothing for this reader. */
  rows: (input: CalendarInput) => CalendarRows | null;
}

const sources = new Map<CalendarKind, CalendarSource>();

/** Called by a module's `index.ts`. */
export function registerCalendarSource(source: CalendarSource): void {
  sources.set(source.kind, source);
}
export function calendarSourceOf(kind: CalendarKind): CalendarSource | undefined {
  return sources.get(kind);
}

function sourcesOf(type: CalendarType | undefined): CalendarSource[] {
  return [...sources.values()].filter(({ kind }) => !type || CALENDAR_KINDS[kind] === type);
}

/** The days from one to another, both included, cut in the company time zone (T-189). */
export function calendarDays(from: string, to: string, timeZone: string): Day[] {
  return Array.from({ length: daysBetween(from, to) + 1 }, (_, index) => {
    const date = addIsoDays(from, index);
    return {
      date,
      start: zonedDayStart(date, timeZone),
      end: zonedDayStart(nextIsoDate(date), timeZone),
    };
  });
}

/** The rows with one line per day they stand on. */
function perDay(rows: CalendarRows, input: CalendarInput) {
  const { on } = rows;
  const first = input.days[0];
  const last = input.days.at(-1);
  if (!first || !last) throw new Error('A calendar needs a day.');
  if ('day' in on)
    return {
      from: rows.from,
      where: and(...rows.where, sql`${on.day} between ${first.date} and ${last.date}`),
      day: on.day,
      allDay: on.at ? sql`0` : sql`1`,
      at: on.at ?? sql`0`,
      starts: on.at ?? sql`null`,
      ends: on.until ?? sql`null`,
    };
  const start = sql`json_extract(d.value, '$.start')`;
  const end = sql`json_extract(d.value, '$.end')`;
  const allDay = sql`(${on.starts} <= ${start} and ${on.ends} >= ${end})`;
  return {
    from: sql`${rows.from} cross join json_each(${JSON.stringify(input.days)}) d`,
    where: and(
      ...rows.where,
      sql`${on.starts} < ${last.end} and ${on.ends} >= ${first.start}`,
      // An entry that ends at midnight isn't on the next day; one without a length is on its own.
      sql`(${on.starts} < ${end} and (${on.starts} >= ${start} or ${on.ends} > ${start}))`,
    ),
    day: sql`json_extract(d.value, '$.date')`,
    allDay,
    at: sql`case when ${allDay} then 0 else max(${on.starts}, ${start}) end`,
    starts: on.starts,
    ends: on.ends,
  };
}

/** Nested, so that Drizzle keeps the table's name of a column in a select list. */
const own = (value: SQL, name: string) => sql`${sql`${value}`}`.as(name);

export interface DayCount {
  date: string;
  type: CalendarType;
  count: number;
}

export function askDays(
  input: CalendarInput,
  type: CalendarType | undefined,
  use: (counts: DayCount[]) => void,
): Ask<CalendarType>[] {
  return sourcesOf(type).map((source) =>
    ask(
      CALENDAR_KINDS[source.kind],
      (): DashboardPart<DayCount[]> | null => {
        const rows = source.rows(input);
        if (!rows) return null;
        const { from, where, day } = perDay(rows, input);
        return {
          statement: input.db
            .select({ date: own(day, 'c_date'), count: own(sql`count(*)`, 'c_count') })
            .from(from)
            .where(where)
            .groupBy(sql`c_date`),
          read: (found) =>
            found.map((row) => ({
              date: String(row.date),
              type: CALENDAR_KINDS[source.kind],
              count: Number(row.count),
            })),
        };
      },
      use,
    ),
  );
}

/** The first `limit` entries of each kind, in the order `compareHits` puts them together. */
export function askEntries(
  input: CalendarInput,
  type: CalendarType | undefined,
  limit: { all: number } | { eachDay: number },
  use: (hits: CalendarHit[]) => void,
): Ask<CalendarType>[] {
  return sourcesOf(type).map((source) =>
    ask(
      CALENDAR_KINDS[source.kind],
      (): DashboardPart<CalendarHit[]> | null => {
        const rows = source.rows(input);
        if (!rows) return null;
        const { from, where, day, allDay, at, starts, ends } = perDay(rows, input);
        const columns: Record<string, SQL> = {
          ...rows.select,
          id: rows.id,
          projectId: rows.projectId,
          date: day,
          allDay,
          startsAt: starts,
          endsAt: ends,
        };
        const names = Object.keys(columns);
        // One place for the order: the numbering of a day and the order of a page.
        const place = sql`${allDay} desc, ${at}, ${rows.order}, ${rows.id}`;
        const inner = sql`select ${sql.join(
          Object.entries(columns).map(([name, value]) => sql`${value} as ${sql.identifier(`c_${name}`)}`),
          sql`, `,
        )}, row_number() over (${
          'eachDay' in limit ? sql`partition by ${day}` : sql`order by ${day}, ${place}`
        }${'eachDay' in limit ? sql` order by ${place}` : sql``}) as c_place from ${from} where ${where}`;
        return {
          statement: input.db
            .select(
              Object.fromEntries(
                names.map((name) => [name, sql`${sql.identifier(`c_${name}`)}`.as(`o_${name}`)]),
              ),
            )
            .from(sql`(${inner})`)
            .where(sql`c_place <= ${'eachDay' in limit ? limit.eachDay : limit.all}`)
            .orderBy(sql`c_date`, sql`c_place`),
          read: (found) =>
            found.map((row) => ({
              record: null,
              state: null,
              ...rows.read(row),
              id: String(row.id),
              kind: source.kind,
              type: CALENDAR_KINDS[source.kind],
              projectId: row.projectId as string | null,
              date: String(row.date),
              allDay: Number(row.allDay) === 1,
              startsAt: row.startsAt as number | null,
              endsAt: row.endsAt as number | null,
            })),
        };
      },
      use,
    ),
  );
}

const typeOrder = new Map(CALENDAR_TYPES.map((type, index) => [type, index]));
const placeOf = (hit: CalendarHit) => typeOrder.get(hit.type) ?? 0;

/** FR-6: by day; what lasts the whole day first, by type; then by time. */
export function sortHits(hits: readonly CalendarHit[], input: CalendarInput): CalendarHit[] {
  const starts = new Map(input.days.map((day) => [day.date, day.start]));
  const timeOf = (hit: CalendarHit) =>
    hit.allDay ? 0 : Math.max(hit.startsAt ?? 0, starts.get(hit.date) ?? 0);
  return hits
    .map((hit, index) => ({ hit, index }))
    .sort(
      (a, b) =>
        a.hit.date.localeCompare(b.hit.date) ||
        Number(b.hit.allDay) - Number(a.hit.allDay) ||
        timeOf(a.hit) - timeOf(b.hit) ||
        placeOf(a.hit) - placeOf(b.hit) ||
        a.index - b.index,
    )
    .map(({ hit }) => hit);
}

// ---- Helpers for the sources -------------------------------------------------------------------

/** The rows of one company in the chosen projects that `visible`, the rule of the list, allows. */
export function inProjects(
  input: CalendarInput,
  columns: { companyId: SQL; projectId: SQL },
  visible: SQL | null,
): SQL[] | null {
  if (!visible || input.projectIds.length === 0) return null;
  return [
    sql`${columns.companyId} = ${input.viewer.companyId}`,
    inJson(columns.projectId, input.projectIds),
    visible,
  ];
}

/** The state of something with one last day. */
export function stateAfter(
  day: unknown,
  today: string,
  state: Exclude<CalendarState, 'done'>,
): CalendarState | null {
  return String(day) < today ? state : null;
}
