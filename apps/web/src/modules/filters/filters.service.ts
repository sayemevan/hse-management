import type {
  CreateSavedFilterRequest,
  FilterList,
  SavedFilterDto,
  SearchOptionsDto,
  UpdateSavedFilterRequest,
} from '@hse/shared';

import { authorizedRequest } from '@/modules/auth/auth-session';
import { queryString } from '@/modules/inspections/inspections.service';

const one = (id: string) => `/me/saved-filters/${encodeURIComponent(id)}`;

/** US-081: the user's own filters, on every device. */
export const savedFiltersService = {
  async list(list: FilterList, projectId: string | null): Promise<SavedFilterDto[]> {
    return (
      await authorizedRequest<SavedFilterDto[]>(
        `/me/saved-filters${queryString({ list, project: projectId })}`,
      )
    ).data;
  },
  async create(body: CreateSavedFilterRequest): Promise<SavedFilterDto> {
    return (await authorizedRequest<SavedFilterDto>('/me/saved-filters', { method: 'POST', body })).data;
  },
  async update(id: string, body: UpdateSavedFilterRequest): Promise<SavedFilterDto> {
    return (await authorizedRequest<SavedFilterDto>(one(id), { method: 'PATCH', body })).data;
  },
  async remove(id: string): Promise<void> {
    await authorizedRequest(one(id), { method: 'DELETE' });
  },
};

/** The projects, people and types the reader may see (US-080 FR-3). */
export async function searchOptions(): Promise<SearchOptionsDto> {
  return (await authorizedRequest<SearchOptionsDto>('/search/options')).data;
}
