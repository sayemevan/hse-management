'use client';

import {
  type FilterList,
  filterFields,
  parseListFilters,
  resolvePeriod,
  type SavedFilterDto,
  zonedIsoDate,
} from '@hse/shared';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useCompany } from '@/modules/tenant/tenant-provider';

import { rememberedFilters, rememberFilters, savedFiltersOf } from './filter-memory';

const SEARCH_DELAY = 300;
/** A slow connection doesn't hold the list back for the default filter. */
const DEFAULT_WAIT = 2000;
const NONE: Readonly<Record<string, string>> = {};

export interface ListFilters {
  list: FilterList;
  projectId: string | null;
  /** What is in force, with the list's own starting value (`implicit`). */
  values: Record<string, string>;
  /** The same for the API: `all` is left out and a period has its days. */
  query: Record<string, string>;
  /** Changes with every change of the filters. */
  key: string;
  /** False until it is known how the list opens (address, default or last filters). */
  ready: boolean;
  /** Filters that were left out because their value isn't valid any more. */
  dropped: string[];
  /** What is typed; it reaches `values` a moment later. */
  search: string;
  setSearch: (text: string) => void;
  set: (changes: Record<string, string | null>) => void;
  /** Removes values that no longer exist and says so. */
  drop: (names: string[]) => void;
  clear: () => void;
  apply: (saved: SavedFilterDto) => void;
  /** The saved filter chosen last, to offer Update after a change. */
  appliedId: string | null;
  setAppliedId: (id: string | null) => void;
}

/** Changes the address in place: Back leaves the list, a sent link has the filters (T-162). */
function write(change: (params: URLSearchParams) => void): void {
  const params = new URLSearchParams(window.location.search);
  change(params);
  const text = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${text ? `?${text}` : ''}`);
}

/**
 * US-080, US-081: the filters of a list, kept in the address. A list opened without filters gets
 * the user's default for it, else the last ones of this session.
 *
 * `implicit` is what a list starts with when nothing is chosen (safety events: `open`); choosing
 * nothing on purpose is then the value `all`. `asAddressed`: the address already says what to show.
 */
export function useListFilters(
  list: FilterList,
  options: { projectId?: string | null; implicit?: Readonly<Record<string, string>>; asAddressed?: boolean } = {},
): ListFilters {
  const projectId = options.projectId ?? null;
  const implicitKey = JSON.stringify(options.implicit ?? NONE);
  const params = useSearchParams();
  const company = useCompany();
  const text = params.toString();
  const searchName = list === 'search' ? 'q' : 'search';
  const timeZone = company?.timeZone ?? 'Asia/Riyadh';

  const parsed = useMemo(
    () => parseListFilters(list, Object.fromEntries(new URLSearchParams(text))),
    [list, text],
  );
  const inAddress = filterFields(list).some((name) => params.has(name));
  const [opened, setOpened] = useState(inAddress || options.asAddressed === true);
  const [left, setLeft] = useState<string[]>([]);
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const ready = opened || inAddress;

  const replaceAll = useCallback(
    (next: Readonly<Record<string, string>>) => {
      setTyped(null);
      write((address) => {
        for (const name of filterFields(list)) address.delete(name);
        for (const [name, value] of Object.entries(next)) address.set(name, value);
      });
    },
    [list],
  );

  // How the list opens: once, and only without filters in the address.
  useEffect(() => {
    if (ready) return;
    const state = { gone: false };
    const wait = new Promise<SavedFilterDto[]>((resolve) => {
      window.setTimeout(() => resolve([]), DEFAULT_WAIT);
    });
    Promise.race([savedFiltersOf(list, projectId), wait])
      .catch((): SavedFilterDto[] => [])
      .then((saved) => {
        if (state.gone) return;
        const usual = saved.find((filter) => filter.isDefault);
        const start = usual
          ? usual.params
          : (parseListFilters(list, rememberedFilters(list, projectId)).values as Record<string, string>);
        if (usual) {
          setAppliedId(usual.id);
          setLeft(usual.dropped);
        }
        if (Object.keys(start).length > 0) {
          replaceAll(start);
          window.setTimeout(() => setOpened(true), 200);
        } else {
          setOpened(true);
        }
      })
      .catch(() => undefined);
    return () => {
      state.gone = true;
    };
  }, [ready, list, projectId, replaceAll]);

  const ownKey = JSON.stringify(parsed.values);
  useEffect(() => {
    if (ready) rememberFilters(list, projectId, JSON.parse(ownKey) as Record<string, string>);
  }, [ready, list, projectId, ownKey]);

  const values = useMemo(
    () => ({
      ...(JSON.parse(implicitKey) as Record<string, string>),
      ...(JSON.parse(ownKey) as Record<string, string>),
    }),
    [implicitKey, ownKey],
  );
  const query = useMemo(() => {
    const resolved = resolvePeriod(values, zonedIsoDate(Date.now(), timeZone));
    if (resolved.filter === 'all') delete resolved.filter;
    return resolved;
  }, [values, timeZone]);

  const set = useCallback((changes: Record<string, string | null>) => {
    setOpened(true);
    setLeft([]);
    write((address) => {
      for (const name of parseListFilters(list, Object.fromEntries(address)).dropped) address.delete(name);
      for (const [name, value] of Object.entries(changes)) {
        if (value) address.set(name, value);
        else address.delete(name);
      }
    });
  }, [list]);

  const inForce = values[searchName] ?? '';
  useEffect(() => {
    if (typed === null || typed.trim() === inForce) return;
    const timer = window.setTimeout(() => set({ [searchName]: typed.trim() || null }), SEARCH_DELAY);
    return () => window.clearTimeout(timer);
  }, [typed, inForce, searchName, set]);

  const drop = useCallback(
    (names: string[]) => {
      set(Object.fromEntries(names.map((name) => [name, null])));
      setLeft(names);
    },
    [set],
  );
  const clear = useCallback(() => {
    setOpened(true);
    setLeft([]);
    setAppliedId(null);
    const implicit = JSON.parse(implicitKey) as Record<string, string>;
    const kept = list === 'search' ? new URLSearchParams(window.location.search).get('q') : null;
    replaceAll({
      ...Object.fromEntries(Object.keys(implicit).map((name) => [name, 'all'])),
      ...(kept ? { q: kept } : {}),
    });
  }, [implicitKey, list, replaceAll]);
  const apply = useCallback(
    (saved: SavedFilterDto) => {
      setOpened(true);
      setAppliedId(saved.id);
      setLeft(saved.dropped);
      replaceAll(saved.params);
    },
    [replaceAll],
  );

  return {
    list,
    projectId,
    values,
    query,
    key: JSON.stringify(query),
    ready,
    dropped: [...new Set([...left, ...parsed.dropped])],
    search: typed ?? inForce,
    setSearch: setTyped,
    set,
    drop,
    clear,
    apply,
    appliedId,
    setAppliedId,
  };
}
