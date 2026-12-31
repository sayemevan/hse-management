import type {
  CompanyDashboardDto,
  MyDashboardDto,
  OverviewSort,
  ProjectDashboardDto,
} from '@hse/shared';

import { authorizedRequest } from '@/modules/auth/auth-session';

/** US-064, US-065. */
export const dashboardService = {
  async mine(): Promise<MyDashboardDto> {
    return (await authorizedRequest<MyDashboardDto>('/dashboard/me')).data;
  },
  async company(status: string, sort: OverviewSort): Promise<CompanyDashboardDto> {
    const query = new URLSearchParams({ sort, ...(status ? { status } : {}) });
    return (await authorizedRequest<CompanyDashboardDto>(`/dashboard/company?${query.toString()}`))
      .data;
  },
  async project(projectId: string): Promise<ProjectDashboardDto> {
    return (
      await authorizedRequest<ProjectDashboardDto>(
        `/projects/${encodeURIComponent(projectId)}/dashboard`,
      )
    ).data;
  },
};
