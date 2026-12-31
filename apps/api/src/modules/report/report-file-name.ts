import { type ReportDocument, zonedIsoDate } from '@hse/shared';

import type { TenantCompany } from '../../core/context/tenant';

import type { ReportRunRow } from './report.schema';

/** `2026-02`, `2026`, or both days. */
function periodName(from: string, to: string): string {
  const lastDay = (year: string, month: string) =>
    new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  const [year = '', month = '', first = ''] = from.split('-');
  const [toYear = '', toMonth = '', last = ''] = to.split('-');
  if (year === toYear && first === '01' && Number(last) === lastDay(toYear, toMonth)) {
    if (month === toMonth) return `${year}-${month}`;
    if (month === '01' && toMonth === '12') return year;
  }
  return from === to ? from : `${from} ${to}`;
}

/**
 * US-069 FR-6: `RMX-02-INS-0044` for a record, else `RMX-02 Safety events 2026-02` with the company
 * in place of several projects. The Latin code stands first, also before an Arabic title.
 */
export function reportFileName(
  run: Pick<ReportRunRow, 'format' | 'recordReference' | 'createdAt'>,
  document: Pick<ReportDocument, 'title' | 'projects' | 'period'>,
  company: Pick<TenantCompany, 'name' | 'timeZone'>,
): string {
  const [only] = document.projects;
  const subject = document.projects.length === 1 && only ? only.code : company.name;
  const name =
    run.recordReference ??
    [
      subject,
      document.title,
      // Without a period: the day it shows.
      document.period
        ? periodName(document.period.from, document.period.to)
        : zonedIsoDate(run.createdAt.getTime(), company.timeZone),
    ].join(' ');
  // Characters that Windows refuses in a file name; a dot would look like an ending.
  // "Co." at the end of a word loses its dot.
  return `${name.replace(/\.(?=\s|$)/g, '').replace(/[<>:"/\\|?*.\p{Cc}]+/gu, '-').slice(0, 150).trim()}.${run.format}`;
}
