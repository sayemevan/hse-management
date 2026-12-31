import { z } from "zod";

import {
  ACTION_PRIORITIES,
  ACTION_STATUSES,
  ACTION_TOPICS,
  ACTION_TYPES,
} from "../actions/action-contracts";
import {
  DOCUMENT_ACCESS,
  DOCUMENT_EXPIRY_FILTERS,
  DOCUMENT_FILE_TYPES,
  DOCUMENT_LIMITS,
  DOCUMENT_SORTS,
} from "../documents/document-contracts";
import { WASTE_TREATMENTS } from "../environment/environment-contracts";
import { EQUIPMENT_FILTERS } from "../equipment/equipment-contracts";
import {
  INSPECTION_FILTERS,
  INSPECTION_STATUSES,
} from "../inspections/inspection-contracts";
import { PERMIT_CATEGORIES, PERMIT_FILTERS } from "../permits/permit-contracts";
import { PROJECT_STATUSES } from "../projects/project-contracts";
import { RISK_BAND_KEYS } from "../risk/risk-contracts";
import {
  RISK_ASSESSMENT_FILTERS,
  RISK_ASSESSMENT_KINDS,
} from "../risk-assessments/risk-assessment-contracts";
import {
  ENVIRONMENT_FILTERS,
  SAFETY_EVENT_FAMILIES,
  SAFETY_EVENT_FILTERS,
  SAFETY_EVENT_STATUSES,
  SAFETY_SEVERITIES,
} from "../safety-events/safety-event-contracts";
import {
  SEARCH_LIMITS,
  SEARCH_STATES,
  SEARCH_TYPES,
} from "../search/search-contracts";
import {
  TOOLBOX_TALK_CATEGORIES,
  TOOLBOX_TALK_FILTERS,
} from "../toolbox-talks/toolbox-talk-contracts";
import {
  WORKFORCE_CATEGORIES,
  WORKFORCE_STATUSES,
} from "../workforce/workforce-contracts";
import { addIsoDays } from "../workforce/workforce-rules";

/**
 * Filters of the main lists, as they stand in the address (US-080, T-162). The web app reads and
 * writes them through `useListFilters`; a saved filter (US-081, T-163) is the same set of
 * parameters, checked with the same schema when it is saved and when it is used.
 */
export const FILTER_LISTS = [
  "search",
  "actions",
  "inspections",
  "safety_events",
  "permits",
  "risk_assessments",
  "toolbox_talks",
  "equipment",
  "waste",
  "documents",
  "workforce",
  "projects",
] as const;
export type FilterList = (typeof FILTER_LISTS)[number];

/** US-081: dates that move with the day. */
export const DATE_PERIODS = [
  "today",
  "last_7_days",
  "last_30_days",
  "this_month",
  "last_month",
  "this_year",
] as const;
export type DatePeriod = (typeof DATE_PERIODS)[number];

/** The days of a period; `today` is the day in the company time zone. */
export function periodRange(
  period: DatePeriod,
  today: string,
): { from: string; to: string } {
  switch (period) {
    case "today":
      return { from: today, to: today };
    case "last_7_days":
      return { from: addIsoDays(today, -6), to: today };
    case "last_30_days":
      return { from: addIsoDays(today, -29), to: today };
    case "this_month":
      return { from: `${today.slice(0, 8)}01`, to: today };
    case "last_month": {
      const to = addIsoDays(`${today.slice(0, 8)}01`, -1);
      return { from: `${to.slice(0, 8)}01`, to };
    }
    case "this_year":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
}

const text = (max = 100) => z.string().trim().min(1).max(max);
const id = z.uuid();
const day = z.iso.date();
const yes = z.literal("true");
/** Several values of a fixed list, separated by commas. */
const many = (values: readonly string[]) =>
  z
    .string()
    .refine(
      (value) => value.split(",").every((part) => values.includes(part)),
      "invalid",
    );
const manyIds = (max: number) =>
  z.string().refine((value) => {
    const parts = value.split(",");
    return (
      parts.length <= max && parts.every((part) => id.safeParse(part).success)
    );
  }, "invalid");
const dates = { from: day, to: day, period: z.enum(DATE_PERIODS) };

const FIELDS = {
  search: {
    q: text(),
    type: many(SEARCH_TYPES),
    project: manyIds(SEARCH_LIMITS.projectsMax),
    state: z.enum(SEARCH_STATES),
    status: z
      .string()
      .regex(/^[a-z_]+(,[a-z_]+)*$/)
      .max(200),
    person: id,
    ...dates,
  },
  actions: {
    search: text(),
    status: many(ACTION_STATUSES),
    due: many(["overdue", "due_today", "due_soon", "on_track"]),
    priority: many(ACTION_PRIORITIES),
    type: many(ACTION_TYPES),
    owner: id,
    place: id,
    source: text(40),
    topic: z.enum(ACTION_TOPICS),
    noAccess: yes,
    voided: yes,
  },
  inspections: {
    search: text(),
    filter: z.enum(INSPECTION_FILTERS),
    status: many(INSPECTION_STATUSES),
    template: id,
    category: id,
    subject: z.string().regex(/^[a-z_]+:[0-9a-f-]{36}$/),
    inspector: id,
    place: id,
    cancelled: yes,
    ...dates,
  },
  safety_events: {
    search: text(),
    /** The tab opens with "open"; `all` shows every event. */
    filter: z.enum([...SAFETY_EVENT_FILTERS, "all"]),
    status: z.enum(SAFETY_EVENT_STATUSES),
    type: id,
    family: z.enum(SAFETY_EVENT_FAMILIES),
    severity: z.enum(SAFETY_SEVERITIES),
    environment: z.enum(ENVIRONMENT_FILTERS),
    reporter: id,
    place: id,
    voided: yes,
    ...dates,
  },
  permits: {
    search: text(),
    filter: z.enum(PERMIT_FILTERS),
    category: z.enum(PERMIT_CATEGORIES),
    template: id,
    place: id,
    date: day,
    mine: yes,
    all: yes,
    ...dates,
  },
  risk_assessments: {
    search: text(),
    filter: z.enum(RISK_ASSESSMENT_FILTERS),
    kind: z.enum(RISK_ASSESSMENT_KINDS),
    band: z.enum(RISK_BAND_KEYS),
    place: id,
    all: yes,
    ...dates,
  },
  toolbox_talks: {
    search: text(),
    filter: z.enum(TOOLBOX_TALK_FILTERS),
    category: z.enum(TOOLBOX_TALK_CATEGORIES),
    topic: id,
    conductor: id,
    attendee: id,
    place: id,
    mine: yes,
    all: yes,
    ...dates,
  },
  equipment: {
    search: text(),
    filter: z.enum(EQUIPMENT_FILTERS),
    category: id,
    project: id,
    unassigned: yes,
    retired: yes,
  },
  waste: {
    search: text(),
    type: id,
    hazardous: z.enum(["true", "false"]),
    treatment: z.enum(WASTE_TREATMENTS),
    proof: z.literal("missing"),
    voided: yes,
    ...dates,
  },
  documents: {
    search: text(),
    category: id,
    tag: text(DOCUMENT_LIMITS.tagMax),
    type: z.enum(DOCUMENT_FILE_TYPES),
    uploader: id,
    access: z.enum(DOCUMENT_ACCESS),
    expiry: z.enum(DOCUMENT_EXPIRY_FILTERS),
    sort: z.enum(DOCUMENT_SORTS),
    ...dates,
  },
  workforce: {
    search: text(),
    status: z.enum(WORKFORCE_STATUSES),
    category: z.enum(WORKFORCE_CATEGORIES),
    position: id,
    nationality: z.string().regex(/^[A-Za-z]{2}$/),
    project: id,
    attention: yes,
    archived: yes,
  },
  projects: {
    search: text(),
    status: many(PROJECT_STATUSES),
    client: text(),
    startFrom: day,
    startTo: day,
    endFrom: day,
    endTo: day,
  },
} satisfies Record<FilterList, Record<string, z.ZodType<string>>>;

export type FilterField<K extends FilterList> = Extract<
  keyof (typeof FIELDS)[K],
  string
>;
export type ListFilterValues<K extends FilterList> = Partial<
  Record<FilterField<K>, string>
>;

export function filterFields(list: FilterList): string[] {
  return Object.keys(FIELDS[list]);
}

/** Values that exist only in one project: the saved filter is shown only there (US-081). */
export const PROJECT_ONLY_FILTERS: readonly string[] = [
  "place",
  "attendee",
  "subject",
];

const RANGES: readonly (readonly [string, string])[] = [
  ["from", "to"],
  ["startFrom", "startTo"],
  ["endFrom", "endTo"],
];

/**
 * Reads the filters of a list from address or saved parameters. Unknown names are ignored (the
 * address may hold other parameters); a known name with an invalid value is left out and named in
 * `dropped`, so the list still opens and says which one (US-080 FR-2).
 */
export function parseListFilters<K extends FilterList>(
  list: K,
  params: Readonly<Record<string, unknown>>,
): { values: ListFilterValues<K>; dropped: string[] } {
  const values: Record<string, string> = {};
  const dropped: string[] = [];
  for (const [name, schema] of Object.entries(
    FIELDS[list] as Record<string, z.ZodType<string>>,
  )) {
    const value = params[name];
    if (value === undefined || value === null || value === "") continue;
    const parsed = schema.safeParse(value);
    if (parsed.success) values[name] = parsed.data;
    else dropped.push(name);
  }
  for (const [from, to] of RANGES) {
    const start = values[from];
    const end = values[to];
    if (start && end && start > end) {
      Reflect.deleteProperty(values, to);
      dropped.push(to);
    }
  }
  return { values: values as ListFilterValues<K>, dropped };
}

/** The parameters for the API: a period becomes its first and last day. */
export function resolvePeriod(
  values: Readonly<Record<string, string | undefined>>,
  today: string,
): Record<string, string> {
  const { period, ...rest } = values;
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(rest))
    if (value) result[name] = value;
  const known = DATE_PERIODS.find((name) => name === period);
  return known ? { ...result, ...periodRange(known, today) } : result;
}

// ---- Saved filters (US-081) --------------------------------------------------------------------

export const SAVED_FILTER_LIMITS = {
  perList: 20,
  nameMin: 2,
  nameMax: 60,
  paramsMaxBytes: 4096,
} as const;

const S = SAVED_FILTER_LIMITS;
const filterName = z
  .string()
  .trim()
  .min(S.nameMin, "tooShort")
  .max(S.nameMax, "tooLong");
const filterParams = z
  .record(z.string().max(40), z.string().max(2000))
  .refine(
    (value) =>
      new TextEncoder().encode(JSON.stringify(value)).length <=
      S.paramsMaxBytes,
    {
      message: "tooLong",
    },
  );

export const createSavedFilterRequestSchema = z.object({
  list: z.enum(FILTER_LISTS),
  /** The open project; kept only when a value belongs to it. */
  projectId: z.uuid().nullable().optional(),
  name: filterName,
  params: filterParams,
  isDefault: z.boolean().default(false),
});
export type CreateSavedFilterRequest = z.input<
  typeof createSavedFilterRequestSchema
>;

export const updateSavedFilterRequestSchema = z.object({
  name: filterName.optional(),
  params: filterParams.optional(),
  projectId: z.uuid().nullable().optional(),
  isDefault: z.boolean().optional(),
});
export type UpdateSavedFilterRequest = z.input<
  typeof updateSavedFilterRequestSchema
>;

export const savedFilterQuerySchema = z.object({
  list: z.enum(FILTER_LISTS),
  project: z.uuid().optional(),
});

export interface SavedFilterDto {
  id: string;
  list: FilterList;
  /** Set when a value belongs to one project. */
  projectId: string | null;
  name: string;
  params: Record<string, string>;
  /** Saved values that are no longer valid and were left out (T-163). */
  dropped: string[];
  isDefault: boolean;
}
