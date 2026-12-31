'use client';

import {
  ACTION_PRIORITIES,
  ACTION_STATUSES,
  ACTION_TYPES,
  type ActionPageDto,
  type ActionSummaryDto,
} from '@hse/shared';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, usePeopleOptions, usePlaceDef } from '@/modules/filters/filter-defs';
import { useListFilters } from '@/modules/filters/use-list-filters';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useCurrentProject } from '@/modules/projects/project-context';
import { ProjectExportButton } from '@/modules/reports/export-button';
import { cn } from '@/utils/cn';

import { ActionCard } from './action-ui';
import { type ActionListFilters, actionsService } from './actions.service';

/** Count chips that are also quick filters (PLT-24). */
const CHIPS = {
  open: { status: ['open', 'in_progress'] },
  overdue: { due: ['overdue'] },
  dueToday: { due: ['due_today'] },
  toVerify: { status: ['completed'] },
  closed: { status: ['closed'] },
} as const satisfies Record<keyof ActionSummaryDto, ActionListFilters>;
type Chip = keyof typeof CHIPS;

const DUE = ['overdue', 'due_today', 'due_soon', 'on_track'] as const;

/** PLT-24: the project's Actions tab. Filters live in the URL, so a link keeps them. */
export function ProjectActionsScreen() {
  const t = useTranslations('actions');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { project } = useCurrentProject();
  const filters = useListFilters('actions', { projectId: project.id });
  const { query, key, ready, values, set } = filters;
  const people = usePeopleOptions();
  const place = usePlaceDef(project.id);
  const [extra, setExtra] = useState<{ key: string; pages: ActionPageDto[] }>({ key: '', pages: [] });
  const pages = extra.key === key ? extra.pages : [];
  const [loadingMore, setLoadingMore] = useState(false);

  const defs = useMemo((): FilterDef[] => {
    const named = <T extends string>(all: readonly T[], label: (value: T) => string) =>
      all.map((value) => ({ value, label: label(value) }));
    return [
      { kind: 'multi', name: 'status', label: t('status.label'), options: named(ACTION_STATUSES, (v) => t(`status.${v}`)) },
      { kind: 'multi', name: 'due', label: t('fields.dueOn'), options: named(DUE, (v) => t(`dueFilter.${v}`)) },
      { kind: 'multi', name: 'priority', label: t('fields.priority'), options: named(ACTION_PRIORITIES, (v) => t(`priority.${v}`)) },
      { kind: 'multi', name: 'type', label: t('fields.type'), options: named(ACTION_TYPES, (v) => t(`type.${v}`)) },
      { kind: 'select', name: 'owner', label: t('fields.owner'), options: people, partial: true },
      place,
      { kind: 'text', name: 'source', label: t('fields.source'), chipOnly: true },
      { kind: 'select', name: 'topic', label: t('topic.label'), options: [{ value: 'environment', label: t('topic.environment') }] },
      { kind: 'check', name: 'noAccess', label: t('filterNoAccess') },
      { kind: 'check', name: 'voided', label: t('filterVoided') },
    ];
  }, [t, people, place]);

  const loaded = useLoad(
    useCallback(
      () =>
        ready
          ? Promise.all([
              actionsService.list(project.id, query),
              actionsService.summary(project.id),
            ])
          : new Promise<never>(() => undefined),
      [project.id, query, ready],
    ),
    `${project.id}?${String(ready)}${key}`,
  );
  const first = loaded.status === 'ready' ? loaded.value[0] : null;
  const summary = loaded.status === 'ready' ? loaded.value[1] : null;
  const items = first ? [first, ...pages].flatMap((page) => page.items) : [];
  const nextCursor = (pages.at(-1) ?? first)?.nextCursor ?? null;

  const loadMore = () => {
    if (nextCursor === null) return;
    setLoadingMore(true);
    actionsService
      .list(project.id, { ...query, cursor: nextCursor })
      .then((page) => {
        setExtra({ key, pages: [...pages, page] });
      }, () => undefined)
      .finally(() => {
        setLoadingMore(false);
      });
  };

  const activeChip = (Object.keys(CHIPS) as Chip[]).find((chip) => {
    const chipFilter: ActionListFilters = CHIPS[chip];
    return (
      (chipFilter.status ?? []).join(',') === (values.status ?? '') &&
      (chipFilter.due ?? []).join(',') === (values.due ?? '')
    );
  });
  const canCreate =
    !readOnly &&
    project.acceptsRecords &&
    project.myPermissions.includes('projects.actions.create');

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        {canCreate ? (
          <Link
            href={`/projects/${project.id}/actions/new`}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-primary px-5 font-medium text-white hover:bg-primary/90"
          >
            <Plus aria-hidden className="size-5" />
            {t('new')}
          </Link>
        ) : null}
      </div>

      <FilterBar
        filters={filters}
        defs={defs}
        searchLabel={t('search')}
        actions={
          <ProjectExportButton reportKey="actions.list" filters={query} total={first ? (items.length === 0 ? 0 : null) : undefined} />
        }
      >
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('show')}>
        {(Object.keys(CHIPS) as Chip[]).map((chip) => {
          const pressed = activeChip === chip;
          return (
            <button
              key={chip}
              type="button"
              aria-pressed={pressed}
              onClick={() => {
                const chipFilter: ActionListFilters = CHIPS[chip];
                set(
                  pressed
                    ? { status: null, due: null }
                    : {
                        status: chipFilter.status?.join(',') ?? null,
                        due: chipFilter.due?.join(',') ?? null,
                      },
                );
              }}
              className={cn(
                'inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium',
                pressed ? 'border-primary bg-primary text-white' : 'border-border hover:bg-muted',
              )}
            >
              {t(`chips.${chip}`)}
              {summary ? (
                <span className="rounded-full bg-background/20 px-1.5 tabular-nums">
                  {summary[chip]}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      </FilterBar>

      {!project.acceptsRecords && project.myPermissions.includes('projects.actions.create') ? (
        <Alert tone="info">{t('notAccepting')}</Alert>
      ) : null}

      {loaded.status === 'error' ? (
        <Alert tone="danger">{errorMessage(loaded.error)}</Alert>
      ) : !first ? (
        <div className="flex items-center gap-3" role="status">
          <Spinner />
          {tc('loading')}
        </div>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <ActionCard key={item.id} item={item} />
            ))}
          </ul>
          {nextCursor !== null ? (
            <Button variant="secondary" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? <Spinner /> : null}
              {t('loadMore')}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
