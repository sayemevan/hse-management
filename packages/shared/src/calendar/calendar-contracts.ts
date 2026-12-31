import { z } from 'zod';

import type { DashboardText } from '../dashboard/dashboard-contracts';
import { addIsoMonths } from '../risk-assessments/risk-assessment-contracts';
import { addIsoDays, daysBetween } from '../workforce/workforce-rules';

/** Calendar (Sprint 19: US-118; T-187 – T-189). */

/** The lines of the calendar, in the order a day shows them (O-380). */
export const CALENDAR_TYPES = [
  'inspections',
  'permits',
  'risk_assessments',
  'toolbox_talks',
  'drills',
  'actions',
  'investigations',
  'worker_records',
  'equipment_inspections',
  'equipment_certificates',
  'documents',
  'projects',
] as const;
export type CalendarType = (typeof CALENDAR_TYPES)[number];

/** What stands on the day. Only projects have two. */
export const CALENDAR_KINDS = {
  inspection: 'inspections',
  permit: 'permits',
  risk_assessment_review: 'risk_assessments',
  toolbox_talk: 'toolbox_talks',
  drill: 'drills',
  action_due: 'actions',
  investigation_due: 'investigations',
  worker_record: 'worker_records',
  equipment_inspection: 'equipment_inspections',
  equipment_certificate: 'equipment_certificates',
  document_expiry: 'documents',
  project_end: 'projects',
  emergency_plan_review: 'projects',
} as const satisfies Record<string, CalendarType>;
export type CalendarKind = keyof typeof CALENDAR_KINDS;

export const CALENDAR_SCOPES = ['mine', 'projects'] as const;
export type CalendarScope = (typeof CALENDAR_SCOPES)[number];

export const CALENDAR_STATES = ['overdue', 'done', 'expired'] as const;
export type CalendarState = (typeof CALENDAR_STATES)[number];

export const CALENDAR_LIMITS = {
  /** Six weeks: a month with the ends of its first and last week. */
  days: 42,
  entryDays: 7,
  pageSize: 100,
  /** Entries shown inside one day of a month. */
  lines: 3,
  /** The page goes this many years back and ahead. */
  years: 5,
} as const;

const common = {
  from: z.iso.date(),
  to: z.iso.date(),
  scope: z.enum(CALENDAR_SCOPES).default('mine'),
  type: z.enum(CALENDAR_TYPES).optional(),
  project: z.uuid().optional(),
};
const period = <T extends z.ZodRawShape>(days: number, more: T) =>
  z.object({ ...common, ...more }).superRefine((query, context) => {
    const { from, to } = query as { from: string; to: string };
    const length = daysBetween(from, to) + 1;
    if (length < 1 || length > days)
      context.addIssue({ code: 'custom', path: ['to'], message: 'period' });
  });

export const calendarDaysQuerySchema = period(CALENDAR_LIMITS.days, {
  /** Also the first entries of each day, for a month with room for them. */
  lines: z.coerce.number().int().min(0).max(CALENDAR_LIMITS.lines).default(0),
});
export const calendarEntriesQuerySchema = period(CALENDAR_LIMITS.entryDays, {
  page: z.coerce.number().int().min(1).max(100).default(1),
});
export type CalendarDaysQuery = z.infer<typeof calendarDaysQuerySchema>;
export type CalendarEntriesQuery = z.infer<typeof calendarEntriesQuerySchema>;

export interface CalendarDayDto {
  /** The day in the company time zone. */
  date: string;
  counts: Partial<Record<CalendarType, number>>;
  /** The first entries, when asked for. */
  lines: CalendarEntryDto[];
}
/** Only days with entries. */
export interface CalendarDaysDto {
  days: CalendarDayDto[];
  unavailable: CalendarType[];
}

export interface CalendarEntryDto {
  id: string;
  kind: CalendarKind;
  type: CalendarType;
  date: string;
  /** Null: the entry has no time. A permit can start before this day and end after it. */
  startsAt: number | null;
  endsAt: number | null;
  /** It lasts the whole of this day. */
  allDay: boolean;
  reference: string | null;
  /** Null when the reader may see that something expires, but not whose it is. */
  title: DashboardText | null;
  /** The record or certificate that expires; of a medical check only the kind. */
  record: { kind: string; type: string | null; name: string | null } | null;
  state: CalendarState | null;
  project: { id: string; code: string; name: string } | null;
  href: string;
}
export interface CalendarEntriesDto {
  items: CalendarEntryDto[];
  more: boolean;
  unavailable: CalendarType[];
}

/** A day of the Umm al-Qura calendar (O-382), made by the platform's own date functions. */
export function hijriDate(isoDate: string, locale: 'en' | 'ar'): { day: string; month: string; year: string } {
  const parts = new Intl.DateTimeFormat(`${locale}-u-ca-islamic-umalqura-nu-latn`, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).formatToParts(Date.parse(`${isoDate}T12:00:00Z`));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return { day: part('day'), month: part('month'), year: part('year') };
}

/** The days of a month's page: whole weeks, 28 to 42 days. */
export function monthPage(isoDate: string, weekStart: number): string[] {
  const first = `${isoDate.slice(0, 7)}-01`;
  const last = addIsoDays(addIsoMonths(first, 1), -1);
  const from = weekOf(first, weekStart)[0] ?? first;
  const to = weekOf(last, weekStart)[6] ?? last;
  return Array.from({ length: daysBetween(from, to) + 1 }, (_, index) => addIsoDays(from, index));
}

/** The seven days of the week a day is in. */
export function weekOf(isoDate: string, weekStart: number): string[] {
  const weekday = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  const from = addIsoDays(isoDate, -((weekday - weekStart + 7) % 7));
  return Array.from({ length: 7 }, (_, index) => addIsoDays(from, index));
}
