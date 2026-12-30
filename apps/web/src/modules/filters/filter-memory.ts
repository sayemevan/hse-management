import type { FilterList, SavedFilterDto } from '@hse/shared';

import { savedFiltersService } from './filters.service';

/**
 * US-080: within a session a list comes back with its last filters. US-081: the saved filters of
 * a list are read once per session, because the default decides how the list opens.
 */
const PREFIX = 'hse.filters.';
const cache = new Map<string, Promise<SavedFilterDto[]>>();
const keyOf = (list: FilterList, projectId: string | null) => `${list}:${projectId ?? ''}`;

export function savedFiltersOf(
  list: FilterList,
  projectId: string | null,
): Promise<SavedFilterDto[]> {
  const key = keyOf(list, projectId);
  const known = cache.get(key);
  if (known) return known;
  const loading = savedFiltersService.list(list, projectId);
  cache.set(key, loading);
  loading.catch(() => cache.delete(key));
  return loading;
}

/** After a change: every project's list of the same kind may show it. */
export function savedFiltersChanged(list: FilterList): void {
  for (const key of [...cache.keys()]) if (key.startsWith(`${list}:`)) cache.delete(key);
}

export function rememberFilters(
  list: FilterList,
  projectId: string | null,
  values: Readonly<Record<string, string>>,
): void {
  try {
    window.sessionStorage.setItem(PREFIX + keyOf(list, projectId), JSON.stringify(values));
  } catch {
    // Storage is full or blocked: the address still keeps the filters.
  }
}

export function rememberedFilters(
  list: FilterList,
  projectId: string | null,
): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(
      window.sessionStorage.getItem(PREFIX + keyOf(list, projectId)) ?? 'null',
    );
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** On sign-out: the next person on this device starts without them. */
export function forgetFilters(): void {
  cache.clear();
  try {
    for (const key of Object.keys(window.sessionStorage))
      if (key.startsWith(PREFIX)) window.sessionStorage.removeItem(key);
  } catch {
    // Nothing is stored.
  }
}
