'use client';

import { DATE_PERIODS } from '@hse/shared';
import { SlidersHorizontal, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useId, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

import { type FilterDef, missingValues, namesOf, useFilterChips } from './filter-defs';
import { PanelDialog } from './panel-dialog';
import { SavedFiltersButton } from './saved-filters';
import type { ListFilters } from './use-list-filters';

/** What the panel and the chips need. Reports have this alone: no search, nothing to save. */
export type FilterState = Pick<ListFilters, 'values' | 'dropped' | 'set' | 'drop' | 'clear'>;

/**
 * US-080, US-081: search, the Filters panel, saved filters, and the filters in force as chips.
 * The same on every list.
 */
export function FilterBar({
  filters,
  defs,
  searchLabel,
  actions,
  children,
}: {
  filters: ListFilters | FilterState;
  defs: readonly FilterDef[];
  /** Without it the page has its own search field. */
  searchLabel?: string;
  /** Beside the Filters button: Export (US-070). */
  actions?: ReactNode;
  /** The list's own quick filters, between the search and the chips. */
  children?: ReactNode;
}) {
  const t = useTranslations('filters');
  const list = 'list' in filters ? filters : null;
  const [open, setOpen] = useState(false);
  const chips = useFilterChips(defs, filters.values);
  const missing = missingValues(defs, filters.values);
  const missingKey = missing.join(',');
  const { drop } = filters;
  useEffect(() => {
    if (missingKey) drop(missingKey.split(','));
  }, [missingKey, drop]);

  const labelOf = (name: string) =>
    defs.find((def) => namesOf(def).includes(name))?.label ?? name;
  const dropped = [...new Set(filters.dropped.map(labelOf))];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        {searchLabel && list ? (
          <div className="flex-1">
            <Input
              type="search"
              dir="auto"
              aria-label={searchLabel}
              placeholder={searchLabel}
              maxLength={100}
              value={list.search}
              onChange={(event) => list.setSearch(event.target.value)}
            />
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setOpen(true)}>
            <SlidersHorizontal aria-hidden className="size-5" />
            {t('button')}
            {chips.length > 0 ? (
              <span className="rounded-full bg-primary px-2 text-sm text-primary-foreground">
                <span aria-hidden>{chips.length}</span>
                <span className="sr-only">{t('active', { count: chips.length })}</span>
              </span>
            ) : null}
          </Button>
          {list ? <SavedFiltersButton filters={list} labelOf={labelOf} /> : null}
          {actions}
        </div>
      </div>
      {children}
      {chips.length > 0 ? (
        <ul aria-label={t('inForce')} className="flex flex-wrap items-center gap-2">
          {chips.map((chip) => {
            const name = chip.value === null ? chip.label : t('chip', { name: chip.label, value: chip.value });
            // A list that starts filtered needs "all" to show everything.
            const clear =
              chip.id === 'filter' && list?.list === 'safety_events' ? { filter: 'all' } : chip.clear;
            return (
              <li key={chip.id}>
                <button
                  type="button"
                  aria-label={t('remove', { name })}
                  onClick={() => filters.set(clear)}
                  className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-full bg-muted px-3 text-start text-sm hover:bg-border"
                >
                  <bdi className="min-w-0 break-words">{name}</bdi>
                  <X aria-hidden className="size-4 shrink-0" />
                </button>
              </li>
            );
          })}
          <li>
            <Button variant="link" size="sm" onClick={filters.clear}>
              {t('clearAll')}
            </Button>
          </li>
        </ul>
      ) : null}
      {dropped.length > 0 ? (
        <Alert tone="info">{t('dropped', { names: dropped.join(t('separator')) })}</Alert>
      ) : null}
      {open ? (
        <PanelDialog
          title={t('button')}
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button variant="secondary" disabled={chips.length === 0} onClick={filters.clear}>
                {t('clearAll')}
              </Button>
              <Button onClick={() => setOpen(false)}>{t('showResults')}</Button>
            </>
          }
        >
          {defs
            .filter((def) => def.kind === 'dates' || !def.chipOnly)
            .map((def) => (
              <FilterField key={namesOf(def)[0]} def={def} filters={filters} />
            ))}
        </PanelDialog>
      ) : null}
    </div>
  );
}

function FilterField({ def, filters }: { def: FilterDef; filters: ListFilters | FilterState }) {
  const t = useTranslations('filters');
  const id = useId();
  const { values, set } = filters;
  if (def.kind === 'dates') {
    const period = def.period ? (values.period ?? '') : '';
    return (
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{def.label}</legend>
        {def.period ? (
          <Select
            aria-label={t('periodLabel', { name: def.label })}
            value={period}
            onChange={(event) => set({ period: event.target.value || null, [def.from]: null, [def.to]: null })}
          >
            <option value="">{t('ownDates')}</option>
            {DATE_PERIODS.map((name) => (
              <option key={name} value={name}>
                {t(`period.${name}`)}
              </option>
            ))}
          </Select>
        ) : null}
        {period ? null : (
          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
            {([def.from, def.to] as const).map((name, index) => (
              <label key={name} className="flex min-w-0 flex-col gap-1 text-sm">
                {index === 0 ? t('from') : t('to')}
                <Input
                  type="date"
                  dir="ltr"
                  value={values[name] ?? ''}
                  {...(index === 0 ? { max: values[def.to] } : { min: values[def.from] })}
                  onChange={(event) => set({ [name]: event.target.value || null })}
                />
              </label>
            ))}
          </div>
        )}
      </fieldset>
    );
  }
  const value = values[def.name] ?? '';
  if (def.kind === 'check')
    return (
      <Checkbox
        id={id}
        label={def.label}
        checked={value === 'true'}
        onChange={(event) => set({ [def.name]: event.target.checked ? 'true' : null })}
      />
    );
  if (def.kind === 'text') return <TextFilter def={def} value={value} set={set} />;
  if (def.kind === 'multi') {
    const chosen = value.split(',').filter(Boolean);
    if (def.options?.length === 0) return null;
    return (
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-medium">{def.label}</legend>
        <div className="flex flex-col gap-1">
          {(def.options ?? []).map((option) => (
            <Checkbox
              key={option.value}
              id={`${id}-${option.value}`}
              label={option.label}
              checked={chosen.includes(option.value)}
              onChange={(event) => {
                const next = event.target.checked
                  ? [...chosen, option.value]
                  : chosen.filter((item) => item !== option.value);
                set({ [def.name]: next.join(',') || null });
              }}
            />
          ))}
        </div>
      </fieldset>
    );
  }
  const known = def.options?.some((option) => option.value === value) ?? false;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {def.label}
      </label>
      <Select
        id={id}
        value={def.usual ? value || def.usual : value === 'all' ? '' : value}
        onChange={(event) =>
          set({
            [def.name]:
              (event.target.value === def.usual ? null : event.target.value) ||
              (def.name === 'filter' && 'list' in filters && filters.list === 'safety_events'
                ? 'all'
                : null),
          })
        }
      >
        {def.usual ? null : <option value="">{t('any')}</option>}
        {value && value !== 'all' && !known ? (
          <option value={value}>{def.options ? t('several') : '…'}</option>
        ) : null}
        {(def.options ?? []).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** Typed text reaches the list a moment after the last key. */
function TextFilter({
  def,
  value,
  set,
}: {
  def: { name: string; label: string };
  value: string;
  set: ListFilters['set'];
}) {
  const id = useId();
  const [text, setText] = useState(value);
  useEffect(() => {
    if (text.trim() === value) return;
    const timer = window.setTimeout(() => set({ [def.name]: text.trim() || null }), 300);
    return () => window.clearTimeout(timer);
    // Only typing writes; "Clear all" closes nothing and is seen in the chips.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {def.label}
      </label>
      <Input id={id} dir="auto" maxLength={100} value={text} onChange={(event) => setText(event.target.value)} />
    </div>
  );
}
