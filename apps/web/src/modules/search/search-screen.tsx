'use client';

import {
  SEARCH_LIMITS,
  SEARCH_STATES,
  SEARCH_STATUS_STATES,
  type SearchDto,
  type SearchOptionsDto,
  SEARCH_TYPES,
  type SearchType,
} from '@hse/shared';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/modules/auth/auth-provider';
import { FilterBar } from '@/modules/filters/filter-bar';
import type { FilterDef } from '@/modules/filters/filter-defs';
import { searchOptions } from '@/modules/filters/filters.service';
import { useListFilters } from '@/modules/filters/use-list-filters';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useSync } from '@/modules/offline/sync-provider';

import { rememberSearch } from './recent-searches';
import { isAbort, searchEverything } from './search.service';
import { NothingFound } from './search-button';
import { isSearchable, ResultBody, useSearchStatus, useUnavailableText } from './search-ui';

/** US-079, US-080: the results page `/search?q=…` with its filters in the address. */
export function SearchScreen() {
  const t = useTranslations('search');
  const errorMessage = useErrorMessage();
  const unavailable = useUnavailableText();
  const status = useSearchStatus();
  const { user } = useAuth();
  const { online } = useSync();
  const userId = user?.id;
  const filters = useListFilters('search');
  const [options, setOptions] = useState<SearchOptionsDto | null>(null);
  const [found, setFound] = useState<{ key: string; result: SearchDto } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    searchOptions().then(setOptions, () => undefined);
  }, []);

  const { query, ready } = filters;
  const q = query.q ?? '';
  const types = (query.type?.split(',') ?? []) as SearchType[];
  const [single] = types.length === 1 ? types : [];
  const statuses = single ? SEARCH_STATUS_STATES[single] : undefined;
  const allowed = (q === '' && types.length > 0) || isSearchable(q);
  // A status belongs to one type: with another choice of types it doesn't count.
  const effective = useMemo(() => {
    const next = { ...query };
    const known = next.status?.split(',').every((value) => statuses && value in statuses);
    if (!known) delete next.status;
    return next;
  }, [query, statuses]);
  const key = `${JSON.stringify(effective)}#${String(attempt)}`;

  useEffect(() => {
    if (!ready || !allowed || !online) return;
    const request = new AbortController();
    searchEverything(effective, request.signal).then(
      (result) => {
        if (!request.signal.aborted) setFound({ key, result });
      },
      (failure: unknown) => {
        if (!isAbort(failure) && !request.signal.aborted) setFailed({ key, message: errorMessage(failure) });
      },
    );
    return () => request.abort();
  }, [ready, allowed, online, effective, key, errorMessage]);
  const result = allowed && found?.key === key ? found.result : null;
  const error = allowed && failed?.key === key ? failed.message : null;

  const defs = useMemo((): FilterDef[] => {
    const known = SEARCH_TYPES.filter((type) => !options || options.types.includes(type));
    return [
      {
        kind: 'multi',
        name: 'type',
        label: t('filter.type'),
        options: known.map((type) => ({ value: type, label: t(`types.${type}`) })),
        partial: true,
      },
      {
        kind: 'multi',
        name: 'project',
        label: t('filter.project'),
        options:
          options?.projects.map((project) => ({
            value: project.id,
            label: `${project.code} ${project.name}${project.archived ? ` (${t('archived')})` : ''}`,
          })) ?? null,
      },
      {
        kind: 'select',
        name: 'state',
        label: t('filter.state'),
        options: SEARCH_STATES.map((state) => ({ value: state, label: t(`state.${state}`) })),
      },
      ...(single && statuses
        ? [
            {
              kind: 'multi' as const,
              name: 'status',
              label: t('filter.status', { type: t(`types.${single}`) }),
              options: Object.keys(statuses).map((value) => ({
                value,
                label: status(single, value) ?? value,
              })),
              partial: true,
            },
          ]
        : []),
      { kind: 'dates', label: t('filter.date'), from: 'from', to: 'to', period: true },
      {
        kind: 'select',
        name: 'person',
        label: t('filter.person'),
        options: options?.people.map((person) => ({ value: person.id, label: person.name })) ?? null,
      },
    ];
  }, [options, single, statuses, status, t]);

  const remember = () => {
    if (q && userId) rememberSearch(userId, q);
  };
  const items = result?.groups.reduce((sum, group) => sum + group.items.length, 0) ?? 0;
  const count = items + (result?.exact && !result.groups.some((g) => g.items.some((i) => i.id === result.exact?.id)) ? 1 : 0);
  const more = () => {
    const [group] = result?.groups ?? [];
    if (!result || !group) return;
    setLoadingMore(true);
    searchEverything({ ...effective, offset: group.items.length }, new AbortController().signal)
      .then(
        (next) => {
          const added = next.groups[0];
          setFound({
            key,
            result: {
              ...result,
              groups: [{ ...group, items: [...group.items, ...(added?.items ?? [])], more: added?.more ?? false }],
            },
          });
        },
        (failure: unknown) => setFailed({ key, message: errorMessage(failure) }),
      )
      .finally(() => setLoadingMore(false));
  };
  const retry = (
    <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>
      {t('retry')}
    </button>
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <form
        role="search"
        className="relative"
        onSubmit={(event) => {
          event.preventDefault();
          filters.set({ q: filters.search.trim() || null });
          if (userId) rememberSearch(userId, filters.search);
        }}
      >
        <Search
          aria-hidden
          className="pointer-events-none absolute inset-y-0 start-3 my-auto size-5 text-muted-foreground"
        />
        <Input
          type="search"
          dir="auto"
          className="ps-11"
          aria-label={t('label')}
          placeholder={t('placeholder')}
          maxLength={SEARCH_LIMITS.textMax}
          value={filters.search}
          onChange={(event) => filters.setSearch(event.target.value)}
        />
      </form>
      <FilterBar filters={filters} defs={defs} />
      <p role="status" className={result && count > 0 ? 'text-sm text-muted-foreground' : 'sr-only'}>
        {result ? t('shown', { count }) : null}
      </p>
      {!online ? <Alert tone="warning">{t('offline')}</Alert> : null}
      {error ? (
        <Alert tone="danger">
          {error} {retry}
        </Alert>
      ) : null}
      {result && result.unavailable.length > 0 ? (
        <Alert tone="warning">
          {unavailable(result.unavailable)} {retry}
        </Alert>
      ) : null}
      {result && result.leftOut.length > 0 ? (
        <Alert tone="info">
          <ul>
            {result.leftOut.map(({ type, filter }) => (
              <li key={type}>
                {t('leftOut', { type: t(`types.${type}`), filter: t(`missing.${filter}`) })}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {!allowed ? (
        <p className="text-muted-foreground">{q ? t('hint') : t('start')}</p>
      ) : !result && !error && online ? (
        <Spinner label={t('searching')} />
      ) : null}
      {result && count === 0 && result.unavailable.length === 0 ? (
        <NothingFound search={q} project={Boolean(query.project)} />
      ) : null}
      {result?.exact ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">{t('exact')}</h2>
          <Link
            href={result.exact.href}
            onClick={remember}
            className="rounded-xl border border-primary p-4 hover:bg-muted"
          >
            <ResultBody item={result.exact} search={q} />
          </Link>
        </section>
      ) : null}
      {result?.groups
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <section key={group.type} className="flex flex-col gap-2">
            <h2 className="font-semibold">{t(`types.${group.type}`)}</h2>
            <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
              {group.items.map((item) => (
                <li key={item.id}>
                  <Link href={item.href} onClick={remember} className="block p-4 hover:bg-muted">
                    <ResultBody item={item} search={q} />
                  </Link>
                </li>
              ))}
            </ul>
            {group.more ? (
              single ? (
                <Button variant="secondary" disabled={loadingMore} onClick={more}>
                  {t('more')}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    filters.set({ type: group.type });
                    window.scrollTo({ top: 0 });
                  }}
                >
                  {t('showAll', { type: t(`types.${group.type}`) })}
                </Button>
              )
            ) : null}
          </section>
        ))}
    </div>
  );
}
