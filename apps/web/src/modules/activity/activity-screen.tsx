'use client';

import {
  ACTIVITY_PERIOD_DAYS,
  type ActivityCenterEntryDto,
  type ActivityCenterOptionsDto,
  daysBetween,
  groupActivity,
} from '@hse/shared';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useSave } from '@/modules/app/use-save';
import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, usePeopleOptions } from '@/modules/filters/filter-defs';
import { useUrlFilters } from '@/modules/filters/use-url-filters';
import { TimelineEntry, useEntriesByDay } from '@/modules/projects/timeline-screen';

import { activityService } from './activity.service';

const FILTERS = ['group', 'project', 'person', 'from', 'to'] as const;

/** US-119: the timelines of all the reader's projects, newest first, 25 at a time. */
export function ActivityScreen() {
  const t = useTranslations('activity');
  const options = useLoad(activityService.options, 'options');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground">{t('intro')}</p>
      </div>
      {options.status !== 'ready' ? (
        <LoadStatus
          error={options.status === 'error' ? options.error : undefined}
          onRetry={options.reload}
        />
      ) : options.value.groups.length === 0 ? (
        <p className="text-muted-foreground">{t('noTimeline')}</p>
      ) : (
        <Entries options={options.value} />
      )}
    </div>
  );
}

function Entries({ options }: { options: ActivityCenterOptionsDto }) {
  const t = useTranslations('activity');
  const tt = useTranslations('timeline');
  const filters = useUrlFilters(FILTERS);
  const people = usePeopleOptions();
  const { from, to } = filters.values;
  const tooLong = Boolean(from && to && daysBetween(from, to) >= ACTIVITY_PERIOD_DAYS);
  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: 'select',
        name: 'group',
        label: t('group'),
        options: options.groups.map((value) => ({ value, label: tt(`group.${value}`) })),
      },
      {
        kind: 'select',
        name: 'project',
        label: t('project'),
        options: options.projects.map(({ id, code, name, archived }) => ({
          value: id,
          label: `${code} · ${name}${archived ? ` (${t('archived')})` : ''}`,
        })),
      },
      { kind: 'select', name: 'person', label: t('person'), options: people, partial: true },
      { kind: 'dates', label: t('period'), from: 'from', to: 'to' },
    ],
    [t, tt, options, people],
  );
  return (
    <>
      <FilterBar filters={filters} defs={defs} />
      {tooLong ? (
        <Alert tone="warning">{t('periodTooLong')}</Alert>
      ) : (
        <Pages
          key={filters.key}
          filters={filters.values}
          filtered={Object.keys(filters.values).length > 0}
          onClear={filters.clear}
        />
      )}
    </>
  );
}

function Pages({
  filters,
  filtered,
  onClear,
}: {
  filters: Record<string, string>;
  filtered: boolean;
  onClear: () => void;
}) {
  const t = useTranslations('activity');
  const tt = useTranslations('timeline');
  const [chosen] = useState(filters);
  const first = useLoad(
    useCallback(() => activityService.list(chosen, null), [chosen]),
    'first',
  );
  const [later, setLater] = useState<{ items: ActivityCenterEntryDto[]; next: string | null } | null>(
    null,
  );
  const more = useSave();
  const status = first.status;
  // "Try again" starts from the first page.
  useEffect(() => {
    if (status !== 'loading') return;
    const timer = window.setTimeout(() => {
      setLater(null);
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [status]);

  if (first.status !== 'ready')
    return (
      <LoadStatus
        error={first.status === 'error' ? first.error : undefined}
        onRetry={first.reload}
      />
    );
  const items = [...first.value.items, ...(later?.items ?? [])];
  const next = later ? later.next : first.value.nextBefore;
  if (items.length === 0)
    return filtered ? (
      <div className="flex flex-col items-start gap-3">
        <p className="text-muted-foreground">{t('noMatch')}</p>
        <Button variant="secondary" onClick={onClear}>
          {t('clearFilters')}
        </Button>
      </div>
    ) : (
      <p className="text-muted-foreground">{t('empty')}</p>
    );
  return (
    <>
      <Days items={items} />
      {more.error ? <Alert tone="danger">{more.error}</Alert> : null}
      {next ? (
        <Button
          variant="secondary"
          disabled={more.saving}
          onClick={() => {
            more.run(activityService.list(chosen, next), (page) => {
              setLater((current) => ({
                items: [...(current?.items ?? []), ...page.items],
                next: page.nextBefore,
              }));
            });
          }}
        >
          {more.saving ? <Spinner /> : null}
          {tt('loadMore')}
        </Button>
      ) : null}
    </>
  );
}

function Days({ items }: { items: ActivityCenterEntryDto[] }) {
  const t = useTranslations('activity');
  const days = useEntriesByDay(items);
  return (
    <div className="flex flex-col gap-6">
      {days.map((day) => (
        <section key={day.label} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-muted-foreground">{day.label}</h2>
          <ol className="flex flex-col gap-2">
            {groupActivity(day.entries).map(([entry, ...rest]) =>
              entry ? (
                <TimelineEntry
                  key={entry.id}
                  entry={entry}
                  href={entry.href}
                  aside={
                    entry.project ? (
                      <Link
                        href={`/projects/${entry.project.id}`}
                        title={entry.project.name}
                        className="inline-flex min-h-8 items-center font-medium text-primary underline-offset-4 hover:underline"
                      >
                        <bdi dir="ltr" className="font-mono">
                          {entry.project.code}
                        </bdi>
                      </Link>
                    ) : null
                  }
                >
                  {rest.length > 0 ? (
                    <details>
                      <summary className="flex min-h-12 cursor-pointer items-center text-sm font-medium text-primary">
                        {t('together', { count: rest.length })}
                      </summary>
                      <ol className="flex flex-col gap-2">
                        {rest.map((one) => (
                          <TimelineEntry key={one.id} entry={one} />
                        ))}
                      </ol>
                    </details>
                  ) : null}
                </TimelineEntry>
              ) : null,
            )}
          </ol>
        </section>
      ))}
    </div>
  );
}
