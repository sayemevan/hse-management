import { z } from "zod";

import { normalizeSearchText } from "../workforce/workforce-rules";

/** Global search (Sprint 17: PLT-44, US-079, US-080; T-158 – T-161, O-320 – O-324). */

/** Order of the groups in the results. */
export const SEARCH_TYPES = [
  "project",
  "document",
  "inspection",
  "safety_event",
  "permit",
  "risk_assessment",
  "action",
  "toolbox_talk",
  "equipment",
  "waste",
  "drill",
  "workforce",
] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export const SEARCH_STATES = ["open", "finished"] as const;
export type SearchState = (typeof SEARCH_STATES)[number];

export const SEARCH_LIMITS = {
  textMin: 2,
  textMax: 100,
  wordsMax: 6,
  perGroup: 5,
  perPage: 25,
  projectsMax: 20,
  recentMax: 5,
} as const;

export const SEARCH_FILTERS = [
  "project",
  "state",
  "status",
  "date",
  "person",
] as const;
export type SearchFilter = (typeof SEARCH_FILTERS)[number];

/** US-080: a filter that a type doesn't understand removes the type from the results. */
export const SEARCH_TYPE_FILTERS: Record<SearchType, readonly SearchFilter[]> =
  {
    project: ["project", "state", "status"],
    document: ["project", "date", "person"],
    inspection: ["project", "state", "status", "date", "person"],
    safety_event: ["project", "state", "status", "date", "person"],
    permit: ["project", "state", "status", "date", "person"],
    risk_assessment: ["project", "state", "status", "date", "person"],
    action: ["project", "state", "status", "date", "person"],
    toolbox_talk: ["project", "state", "status", "date", "person"],
    equipment: ["project"],
    waste: ["project", "date"],
    drill: ["project", "state", "status", "date", "person"],
    workforce: [],
  };

/** "Open" and "Finished", defined once per type (US-080). */
export const SEARCH_STATUS_STATES: Partial<
  Record<SearchType, Record<string, SearchState>>
> = {
  project: {
    planning: "open",
    mobilization: "open",
    active: "open",
    on_hold: "open",
    completed: "finished",
    archived: "finished",
  },
  inspection: {
    draft: "open",
    in_progress: "open",
    submitted: "open",
    approved: "open",
    closed: "finished",
  },
  safety_event: {
    reported: "open",
    under_investigation: "open",
    corrective_action: "open",
    verification: "open",
    closed: "finished",
  },
  permit: {
    draft: "open",
    pending: "open",
    approved: "open",
    active: "open",
    closed: "finished",
    expired: "finished",
  },
  risk_assessment: { draft: "open", submitted: "open", approved: "finished" },
  action: {
    open: "open",
    in_progress: "open",
    completed: "open",
    verified: "open",
    closed: "finished",
  },
  toolbox_talk: { draft: "open", in_progress: "open", completed: "finished" },
  drill: { planned: "open", held: "open", closed: "finished" },
};

export function searchStatusesOf(
  type: SearchType,
  state: SearchState,
): string[] {
  return Object.entries(SEARCH_STATUS_STATES[type] ?? {})
    .filter(([, value]) => value === state)
    .map(([status]) => status);
}

/** The words that must all be found (T-160), normalised like the stored search key. */
export function searchWords(text: string): string[] {
  return [
    ...new Set(normalizeSearchText(text).split(" ").filter(Boolean)),
  ].slice(0, SEARCH_LIMITS.wordsMax);
}

/** Record number codes by type (T-161). */
export const SEARCH_NUMBER_CODES: Partial<Record<SearchType, string>> = {
  document: "DOC",
  inspection: "INS",
  safety_event: "EVT",
  permit: "PTW",
  risk_assessment: "RA",
  action: "ACT",
  toolbox_talk: "TBT",
  waste: "WST",
  drill: "DRL",
};

export interface RecordNumberSearch {
  /** The project code before the type code, upper case; null = any project. */
  projectCode: string | null;
  /** The type code (`PTW`), or null for a number alone. */
  code: string | null;
  number: number;
}

/** "RMX-02-PTW-0014", "PTW-14", "ptw 14" or "14"; Arabic digits too. A revision is ignored. */
export function parseRecordNumber(text: string): RecordNumberSearch | null {
  const value = normalizeSearchText(text).toUpperCase();
  if (/^0*\d{1,6}$/.test(value)) {
    const number = Number(value);
    return number > 0 ? { projectCode: null, code: null, number } : null;
  }
  const codes = Object.values(SEARCH_NUMBER_CODES).join("|");
  const match = new RegExp(
    `^(?:(.+)-)?(${codes})[- ]?0*(\\d{1,6})(?: REV\\.? ?\\d+)?$`,
  ).exec(value);
  const number = Number(match?.[3] ?? 0);
  if (!match || number < 1) return null;
  return { projectCode: match[1] ?? null, code: match[2] ?? null, number };
}

/** T-161: the number a list of one type looks up, or null when the text isn't one. */
export function recordNumberFor(type: SearchType, text: string): number | null {
  const parsed = parseRecordNumber(text);
  if (!parsed) return null;
  return parsed.code === null || parsed.code === SEARCH_NUMBER_CODES[type]
    ? parsed.number
    : null;
}

// ---- Request ---------------------------------------------------------------------------------

const csvOf = <T extends string>(item: z.ZodType<T, string>, max: number) =>
  z
    .string()
    .optional()
    .transform((value) => [
      ...new Set((value ?? "").split(",").filter(Boolean)),
    ])
    .pipe(z.array(item).max(max));

export const searchQuerySchema = z
  .object({
    q: z.string().trim().max(SEARCH_LIMITS.textMax, "tooLong").default(""),
    type: csvOf(z.enum(SEARCH_TYPES), SEARCH_TYPES.length),
    project: csvOf(z.uuid(), SEARCH_LIMITS.projectsMax),
    state: z.enum(SEARCH_STATES).optional(),
    /** Only with exactly one type: that module's own statuses. */
    status: csvOf(z.string().max(40), 10),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    person: z.uuid().optional(),
    offset: z.coerce.number().int().min(0).max(10000).default(0),
  })
  .superRefine((value, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    const words = searchWords(value.q);
    if (value.q === "") {
      if (value.type.length === 0) issue("q", "required");
    } else if (
      words.length === 0 ||
      (words.join("").length < SEARCH_LIMITS.textMin &&
        !/^\d$/.test(words.join("")))
    ) {
      issue("q", "tooShort");
    }
    if (value.from && value.to && value.from > value.to)
      issue("to", "endBeforeStart");
    if (value.status.length > 0) {
      const [type] = value.type;
      const known =
        value.type.length === 1 && type
          ? SEARCH_STATUS_STATES[type]
          : undefined;
      if (!known || value.status.some((status) => !(status in known)))
        issue("status", "invalid");
    }
  });
export type SearchQuery = z.output<typeof searchQuerySchema>;

// ---- Response --------------------------------------------------------------------------------

export interface SearchResultDto {
  type: SearchType;
  id: string;
  /** Record number, project code, asset code or employee ID. */
  reference: string | null;
  /** Both languages; the same text in both when the record has one. */
  title: { en: string | null; ar: string | null };
  /** One more line: client, own number, employer, serial number … */
  detail: string | null;
  status: string | null;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  /** O-321. */
  projectArchived: boolean;
  /** Voided, cancelled, rejected or retired: found only by exact number, and marked. */
  ended: "voided" | "cancelled" | "rejected" | "retired" | null;
  /** The number was searched for exactly. */
  exact: boolean;
  href: string;
  updatedAt: number;
}

export interface SearchGroupDto {
  type: SearchType;
  items: SearchResultDto[];
  more: boolean;
}

export interface SearchDto {
  /** The one record with the full number that was typed. */
  exact: SearchResultDto | null;
  /** One group per type; a chosen single type has up to 25 items per page. */
  groups: SearchGroupDto[];
  /** Types that couldn't be searched just now. */
  unavailable: SearchType[];
  /** Chosen or possible types left out, with the filter they don't have (US-080). */
  leftOut: { type: SearchType; filter: SearchFilter }[];
}

export interface SearchOptionsDto {
  /** The types the reader can find anything in. */
  types: SearchType[];
  projects: { id: string; code: string; name: string; archived: boolean }[];
  people: { id: string; name: string }[];
}
