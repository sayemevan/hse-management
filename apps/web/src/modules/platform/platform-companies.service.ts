import type {
  ExtendTrialRequest,
  LiftSuspensionRequest,
  PaginationMeta,
  PlanPricesRequest,
  PlatformCompanyDetailDto,
  PlatformCompanyListItemDto,
  PlatformPlanDto,
  SuspendCompanyRequest,
} from '@hse/shared';

import { authorizedRequest } from '@/modules/auth/auth-session';

const one = (id: string, suffix = '') =>
  `/platform/companies/${encodeURIComponent(id)}${suffix}`;

async function post(path: string, body: unknown): Promise<PlatformCompanyDetailDto> {
  return (await authorizedRequest<PlatformCompanyDetailDto>(path, { method: 'POST', body })).data;
}

/** The System Owner's companies and plans (US-085, US-116, US-117). */
export const platformCompaniesService = {
  async list(
    values: Readonly<Record<string, string>>,
    pageSize = 25,
  ): Promise<{ items: PlatformCompanyListItemDto[]; meta: PaginationMeta | undefined }> {
    const query = new URLSearchParams({ ...values, pageSize: String(pageSize) });
    const response = await authorizedRequest<PlatformCompanyListItemDto[]>(
      `/platform/companies?${query.toString()}`,
    );
    return { items: response.data, meta: response.meta as PaginationMeta | undefined };
  },

  /** For a filter: the first 100. */
  async options(): Promise<{ value: string; label: string }[]> {
    const { items } = await this.list({}, 100);
    return items.map((company) => ({ value: company.id, label: company.name }));
  },

  async detail(id: string): Promise<PlatformCompanyDetailDto> {
    return (await authorizedRequest<PlatformCompanyDetailDto>(one(id))).data;
  },

  suspend: (id: string, body: SuspendCompanyRequest) => post(one(id, '/suspend'), body),
  lift: (id: string, body: LiftSuspensionRequest) => post(one(id, '/lift-suspension'), body),
  extendTrial: (id: string, body: ExtendTrialRequest) => post(one(id, '/trial-extension'), body),

  async plans(): Promise<PlatformPlanDto[]> {
    return (await authorizedRequest<PlatformPlanDto[]>('/platform/plans')).data;
  },

  async setPrices(code: string, body: PlanPricesRequest): Promise<PlatformPlanDto> {
    return (
      await authorizedRequest<PlatformPlanDto>(
        `/platform/plans/${encodeURIComponent(code)}/prices`,
        { method: 'PUT', body },
      )
    ).data;
  },
};
