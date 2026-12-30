import { normalizeSearchText, SEARCH_LIMITS } from '@hse/shared';

/** US-079: the last five searches, on this device only; removed on sign-out. */
const PREFIX = 'hse.search.recent.';

export function recentSearches(userId: string): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(PREFIX + userId) ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberSearch(userId: string, text: string): void {
  const value = text.trim();
  if (value === '') return;
  const key = normalizeSearchText(value);
  const next = [
    value,
    ...recentSearches(userId).filter((item) => normalizeSearchText(item) !== key),
  ].slice(0, SEARCH_LIMITS.recentMax);
  try {
    window.localStorage.setItem(PREFIX + userId, JSON.stringify(next));
  } catch {
    // Without storage there are no recent searches.
  }
}

/** One user's with `userId`, everyone's without (sign-out). */
export function forgetSearches(userId?: string): void {
  try {
    for (const key of Object.keys(window.localStorage))
      if (key.startsWith(PREFIX + (userId ?? ''))) window.localStorage.removeItem(key);
  } catch {
    // Nothing is stored.
  }
}
