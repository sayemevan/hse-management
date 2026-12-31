import { zonedIsoDate } from '../utils/date';
import type { ReportColumnType, ReportValue } from './report-contracts';

const tag = (language: string) =>
  `${language.startsWith('ar') ? 'ar' : 'en-GB'}-u-ca-gregory-nu-latn`;

/** `1 Nov 2026`: Gregorian, Western digits (O-10). */
export function reportDay(isoDate: string, language: string): string {
  return new Intl.DateTimeFormat(tag(language), {
    timeZone: 'UTC',
    day: 'numeric',
    month: language.startsWith('ar') ? 'long' : 'short',
    year: 'numeric',
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

/** `1 Nov 2026, 14:05` in the company time zone. */
export function reportTime(epochMs: number, language: string, timeZone: string): string {
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(epochMs);
  const separator = language.startsWith('ar') ? '، ' : ', ';
  return `${reportDay(zonedIsoDate(epochMs, timeZone), language)}${separator}${clock}`;
}

/** One value as people read it, on screen and in the PDF. Empty values are a dash. */
export function reportValueText(
  type: ReportColumnType,
  value: ReportValue,
  options: { language: string; timeZone: string },
): string {
  if (value === null || value === '') return '—';
  if (typeof value === 'number') {
    if (type === 'datetime') return reportTime(value, options.language, options.timeZone);
    const text = value.toLocaleString('en-US', { maximumFractionDigits: type === 'percent' ? 0 : 2 });
    return type === 'percent' ? `${text} %` : text;
  }
  return type === 'date' ? reportDay(value, options.language) : value;
}
