'use client';

import { DATE_PERIODS, type PlaceDto } from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useDateFormat } from '@/modules/i18n/use-date-format';
import { placesService } from '@/modules/projects/structure.service';

import { searchOptions } from './filters.service';

export interface FilterOption {
  value: string;
  label: string;
}

interface Field {
  name: string;
  label: string;
  /** Only a chip: the list has its own control, or only links set it. */
  chipOnly?: boolean;
}

/** One filter of a list: its control in the panel and its text on a chip. */
export type FilterDef =
  | (Field & {
      kind: 'select';
      /** `null` while they load. */
      options: readonly FilterOption[] | null;
      /** Not every possible value is offered, so an unknown one stays in force. */
      partial?: boolean;
      /** What the page shows when nothing is chosen; it takes the place of "Any". */
      usual?: string;
    })
  | (Field & { kind: 'multi'; options: readonly FilterOption[] | null; partial?: boolean })
  | (Field & { kind: 'check' })
  | (Field & { kind: 'text' })
  | { kind: 'dates'; label: string; from: string; to: string; period?: boolean };

export function namesOf(def: FilterDef): string[] {
  if (def.kind !== 'dates') return [def.name];
  return def.period ? [def.from, def.to, 'period'] : [def.from, def.to];
}

export interface FilterChip {
  id: string;
  label: string;
  value: string | null;
  clear: Record<string, null>;
}

/** "Project: RMX-02": the filters in force, each of which can be removed. */
export function useFilterChips(
  defs: readonly FilterDef[],
  values: Readonly<Record<string, string>>,
): FilterChip[] {
  const t = useTranslations('filters');
  const { calendarDate } = useDateFormat();
  return defs.flatMap((def): FilterChip[] => {
    const clear = Object.fromEntries(namesOf(def).map((name) => [name, null]));
    if (def.kind === 'dates') {
      const period = def.period ? DATE_PERIODS.find((name) => name === values.period) : undefined;
      const from = values[def.from];
      const to = values[def.to];
      if (!period && !from && !to) return [];
      const value = period
        ? t(`period.${period}`)
        : from && to
          ? t('between', { from: calendarDate(from), to: calendarDate(to) })
          : from
            ? t('since', { date: calendarDate(from) })
            : t('until', { date: calendarDate(to ?? null) });
      return [{ id: def.from, label: def.label, value, clear }];
    }
    const value = values[def.name];
    const usual = def.kind === 'select' ? def.usual : undefined;
    // "all" is no filter on a list; where a page starts narrower it is a choice of its own.
    if (!value || value === (usual ?? 'all')) return [];
    if (def.kind === 'check') return [{ id: def.name, label: def.label, value: null, clear }];
    if (def.kind === 'text') return [{ id: def.name, label: def.label, value, clear }];
    const names = value
      .split(',')
      .map((part) => def.options?.find((option) => option.value === part)?.label ?? (def.options ? t('unknown') : '…'));
    return [{ id: def.name, label: def.label, value: names.join(t('separator')), clear }];
  });
}

/** Values that were chosen but no longer exist (US-081 FR-3). */
export function missingValues(
  defs: readonly FilterDef[],
  values: Readonly<Record<string, string>>,
): string[] {
  return defs.flatMap((def) => {
    if ((def.kind !== 'select' && def.kind !== 'multi') || def.partial || !def.options) return [];
    const value = values[def.name];
    if (!value || value === 'all') return [];
    const known = new Set(def.options.map((option) => option.value));
    return value.split(',').every((part) => known.has(part)) ? [] : [def.name];
  });
}

/** Options that come from the API; `null` until they are there, and when they can't be read. */
export function useOptions(load: () => Promise<FilterOption[]>): FilterOption[] | null {
  const [options, setOptions] = useState<FilterOption[] | null>(null);
  useEffect(() => {
    const state = { gone: false };
    load().then(
      (next) => {
        if (!state.gone) setOptions(next);
      },
      () => undefined,
    );
    return () => {
      state.gone = true;
    };
  }, [load]);
  return options;
}

function flatten(places: readonly PlaceDto[], path = ''): FilterOption[] {
  return places.flatMap((place) => {
    const label = path ? `${path} › ${place.name}` : place.name;
    return [{ value: place.id, label }, ...flatten(place.children, label)];
  });
}

/** Areas, locations and work zones of a project, inactive ones too: old records keep them. */
export const loadPlaces = (projectId: string): Promise<FilterOption[]> =>
  placesService.tree(projectId, true).then((tree) => flatten(tree.areas));

export function usePlaceDef(projectId: string): FilterDef {
  const t = useTranslations('filters');
  const options = useOptions(
    useCallback(() => loadPlaces(projectId), [projectId]),
  );
  return useMemo(() => ({ kind: 'select', name: 'place', label: t('place'), options }), [t, options]);
}

/** The people the reader may see. */
export const loadPeople = (): Promise<FilterOption[]> =>
  searchOptions().then(({ people }) =>
    people.map((person) => ({ value: person.id, label: person.name })),
  );

export function usePeopleOptions(): FilterOption[] | null {
  return useOptions(loadPeople);
}
