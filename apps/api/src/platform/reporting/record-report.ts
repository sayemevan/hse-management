import {
  REPORT_LIMITS,
  type ReportBlock,
  type ReportDetail,
  reportList,
  reportText,
  type ReportTextKey,
  reportTime,
} from '@hse/shared';

import type { RequestMeta } from '../../core/http/request-meta';
import type { ReportContext } from './report-engine';

/** Services ask who is calling; a report is built by the queue. */
export const REPORT_META: RequestMeta = {
  requestId: 'report',
  ipAddress: null,
  userAgent: null,
};

/** The words of one report: its fixed texts, people with times, and details without a value left out. */
export function reportWords(context: Pick<ReportContext, 'language' | 'company'>) {
  const { language } = context;
  const say = (key: ReportTextKey, values?: Record<string, string | number>) =>
    reportText(key, language, values);
  const detail = (
    key: ReportTextKey,
    value: string | number | null | undefined,
    type: ReportDetail['type'] = 'text',
  ): ReportDetail[] =>
    value === null || value === undefined || value === ''
      ? []
      : [{ label: say(key), type, value }];
  return {
    say,
    detail,
    list: (parts: readonly string[]) => reportList(parts, language),
    time: (at: number) => reportTime(at, language, context.company.timeZone),
    /** `Sara Ahmed, 1 Nov 2026, 14:05`; the time alone when the person isn't known. */
    byAt(name: string | null | undefined, at: number): string {
      const when = reportTime(at, language, context.company.timeZone);
      return name ? say('byAt', { name, at: when }) : when;
    },
  };
}

/** Photos per item and per report: counts what is left out instead of dropping it silently. */
export class PhotoLimit {
  private left: number = REPORT_LIMITS.photosPerReport;

  constructor(private readonly perGroup: number) {}

  block(groups: readonly { caption: string; fileIds: readonly string[] }[]): ReportBlock[] {
    const items: { fileId: string; caption: string }[] = [];
    let leftOut = 0;
    for (const { caption, fileIds } of groups) {
      const shown = fileIds.slice(0, Math.min(this.perGroup, this.left));
      this.left -= shown.length;
      leftOut += fileIds.length - shown.length;
      items.push(...shown.map((fileId) => ({ fileId, caption })));
    }
    return items.length + leftOut > 0 ? [{ kind: 'photos', items, leftOut }] : [];
  }
}
