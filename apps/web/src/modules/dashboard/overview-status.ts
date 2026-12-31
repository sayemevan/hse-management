import { OVERVIEW_DEFAULT_STATUSES, OVERVIEW_STATUSES, type ProjectStatus } from '@hse/shared';

/** The statuses of an address; unknown ones are left out, and none means the usual ones. */
export function statusesOf(value: string | null): readonly ProjectStatus[] {
  if (value === 'all') return OVERVIEW_STATUSES;
  const parts = value?.split(',') ?? [];
  const known = OVERVIEW_STATUSES.filter((status) => parts.includes(status));
  return known.length > 0 ? known : OVERVIEW_DEFAULT_STATUSES;
}

/** Empty for the usual ones, so that their address stays short. */
export function statusParam(statuses: readonly ProjectStatus[]): string {
  if (statuses.length === OVERVIEW_STATUSES.length) return 'all';
  const text = statuses.join(',');
  return text === OVERVIEW_DEFAULT_STATUSES.join(',') ? '' : text;
}
