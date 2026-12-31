import type {
  CreateReportRunRequest,
  ReportListDto,
  ReportPreviewDto,
  ReportRunDto,
  ReportRunPageDto,
} from '@hse/shared';

import { authorizedBlob, authorizedRequest } from '@/modules/auth/auth-session';
import { queryString } from '@/modules/inspections/inspections.service';

const run = (id: string) => `/report-runs/${encodeURIComponent(id)}`;

/** A preview asks for the same as a file (T-166). */
export type ReportPreviewRequest = Omit<CreateReportRunRequest, 'format' | 'recordId'>;

/** PLT-45, US-069. */
export const reportsService = {
  list: async () => (await authorizedRequest<ReportListDto>('/reports')).data,
  preview: async ({ reportKey, language, from, to, projectIds, filters }: ReportPreviewRequest) =>
    (
      await authorizedRequest<ReportPreviewDto>(
        `/reports/${encodeURIComponent(reportKey)}/preview${queryString({
          ...filters,
          language,
          from,
          to,
          projects: projectIds,
        })}`,
      )
    ).data,
  /** `key`: pressing twice, or a second try after a lost answer, makes one file. */
  create: async (body: CreateReportRunRequest, key: string) =>
    (
      await authorizedRequest<ReportRunDto>('/report-runs', {
        method: 'POST',
        body,
        idempotencyKey: key,
      })
    ).data,
  run: async (id: string) => (await authorizedRequest<ReportRunDto>(run(id))).data,
  runs: async (before: string | null) =>
    (
      await authorizedRequest<ReportRunPageDto>(
        `/report-runs${before ? `?before=${encodeURIComponent(before)}` : ''}`,
      )
    ).data,
  content: (id: string) => authorizedBlob(`${run(id)}/content`),
};

/** Saves the file under the name the API gave it. */
export async function saveReport(item: Pick<ReportRunDto, 'id' | 'fileName'>): Promise<void> {
  const url = URL.createObjectURL(await reportsService.content(item.id));
  const link = document.createElement('a');
  link.href = url;
  link.download = item.fileName ?? 'report';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}
