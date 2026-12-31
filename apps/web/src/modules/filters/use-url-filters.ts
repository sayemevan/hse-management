'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';

import type { FilterState } from './filter-bar';

function write(change: (params: URLSearchParams) => void): void {
  const params = new URLSearchParams(window.location.search);
  change(params);
  const text = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${text ? `?${text}` : ''}`);
}

/**
 * Filters kept in the address (T-162), for pages without saved filters: users, the audit log and
 * the platform's lists. `names` must not change. `page` starts again with every other filter.
 */
export function useUrlFilters(names: readonly string[]): FilterState & {
  /** Changes with every change of the filters. */
  key: string;
} {
  const text = useSearchParams().toString();
  const [dropped, setDropped] = useState<string[]>([]);
  return useMemo(() => {
    const params = new URLSearchParams(text);
    const values: Record<string, string> = {};
    for (const name of names) {
      const value = params.get(name);
      if (value) values[name] = value;
    }
    const set = (changes: Record<string, string | null>) => {
      setDropped([]);
      write((address) => {
        if (!('page' in changes)) address.delete('page');
        for (const [name, value] of Object.entries(changes)) {
          if (value) address.set(name, value);
          else address.delete(name);
        }
      });
    };
    return {
      values,
      dropped,
      key: JSON.stringify(values),
      set,
      drop: (gone: string[]) => {
        set(Object.fromEntries(gone.map((name) => [name, null])));
        setDropped(gone);
      },
      clear: () => set(Object.fromEntries(names.map((name) => [name, null]))),
    };
  }, [names, text, dropped]);
}
