import { addIsoDays, addIsoMonths, CALENDAR_LIMITS } from '@hse/shared';

export const CALENDAR_VIEWS = ['day', 'week', 'month'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

/** The first and last day the calendar goes to. */
export function calendarRange(today: string): { min: string; max: string } {
  return {
    min: addIsoMonths(today, -12 * CALENDAR_LIMITS.years),
    max: addIsoMonths(today, 12 * CALENDAR_LIMITS.years),
  };
}

/** The day in the address, or today when it is no day or too far away. */
export function shownDay(value: string | undefined, today: string): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return today;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return today;
  const { min, max } = calendarRange(today);
  return value < min || value > max ? today : value;
}

/** The day that Previous and Next go to; null at the end of the calendar. */
export function stepped(
  day: string,
  view: CalendarView,
  step: 1 | -1,
  today: string,
): string | null {
  const next =
    view === 'month' ? addIsoMonths(day, step) : addIsoDays(day, step * (view === 'week' ? 7 : 1));
  const { min, max } = calendarRange(today);
  return next < min || next > max ? null : next;
}

/** The day an arrow key goes to. In Arabic the days run from right to left. */
export function dayOfKey(day: string, key: string, rtl: boolean): string | null {
  const sideways = rtl ? -1 : 1;
  switch (key) {
    case 'ArrowRight':
      return addIsoDays(day, sideways);
    case 'ArrowLeft':
      return addIsoDays(day, -sideways);
    case 'ArrowDown':
      return addIsoDays(day, 7);
    case 'ArrowUp':
      return addIsoDays(day, -7);
    default:
      return null;
  }
}

/** On the phone a week starts with today; the days before it come after. */
export function todayFirst(days: readonly string[], today: string): string[] {
  return days.includes(today)
    ? [...days.filter((day) => day >= today), ...days.filter((day) => day < today)]
    : [...days];
}
