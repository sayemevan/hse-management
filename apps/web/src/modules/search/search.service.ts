import type { SearchDto } from '@hse/shared';

import { authorizedRequest } from '@/modules/auth/auth-session';
import { queryString } from '@/modules/inspections/inspections.service';

/** PLT-44, US-079, US-080. An older request is cancelled through `signal`. */
export async function searchEverything(
  query: Record<string, unknown>,
  signal: AbortSignal,
): Promise<SearchDto> {
  return (await authorizedRequest<SearchDto>(`/search${queryString(query)}`, { signal })).data;
}

export const isAbort = (error: unknown) =>
  error instanceof DOMException && error.name === 'AbortError';

/** The address of the results page. */
export const searchHref = (query: Record<string, unknown>) => `/search${queryString(query)}`;
