import type { DateFormat, TimeFormat } from '../company/company-contracts';

export interface DateFormatOptions {
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  timeZone: string;
  locale: string;
}

/**
 * Formats epoch-ms times with the company's date and time formats (US-013 FR-3). Digits are always
 * Western (O-10); the 12-hour marker is translated.
 */
export function formatDateParts(
  time: number,
  options: DateFormatOptions,
  withTime: boolean,
): string {
  const parts = new Intl.DateTimeFormat(`${options.locale}-u-nu-latn`, {
    timeZone: options.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: options.timeFormat === '12h' ? 'h12' : 'h23',
  }).formatToParts(time);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';

  const [day, month, year] = [part('day'), part('month'), part('year')];
  const date =
    options.dateFormat === 'MM/DD/YYYY'
      ? `${month}/${day}/${year}`
      : options.dateFormat === 'YYYY-MM-DD'
        ? `${year}-${month}-${day}`
        : `${day}/${month}/${year}`;
  if (!withTime) return date;

  const clock = `${part('hour')}:${part('minute')}`;
  const period = part('dayPeriod');
  return `${date} ${options.timeFormat === '12h' && period ? `${clock} ${period}` : clock}`;
}

/** Unicode LEFT-TO-RIGHT ISOLATE (U+2066) and POP DIRECTIONAL ISOLATE (U+2069). */
export const LTR_ISOLATE = String.fromCharCode(0x2066);
export const POP_ISOLATE = String.fromCharCode(0x2069);

/** Codes and dates inside a sentence that may be Arabic. */
export const ltrText = (text: string) => `${LTR_ISOLATE}${text}${POP_ISOLATE}`;

/**
 * A calendar day `YYYY-MM-DD` (project dates, T-36) in the company's date format. Wrapped in a
 * left-to-right isolate so "31-12-2026" doesn't reorder inside an Arabic sentence.
 */
export function formatCalendarDate(iso: string | null, options: DateFormatOptions): string {
  if (iso === null) return '—';
  return ltrText(
    formatDateParts(Date.parse(`${iso}T12:00:00Z`), { ...options, timeZone: 'UTC' }, false),
  );
}
