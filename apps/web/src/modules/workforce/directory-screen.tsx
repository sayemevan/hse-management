'use client';

import {
  WORKFORCE_CATEGORIES,
  WORKFORCE_STATUSES,
  type WorkforcePageDto,
  type WorkforceRowDto,
} from '@hse/shared';
import { UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useAuth } from '@/modules/auth/auth-provider';
import { hasPermission } from '@/modules/auth/require-permission';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, useOptions } from '@/modules/filters/filter-defs';
import { searchOptions } from '@/modules/filters/filters.service';
import { useListFilters } from '@/modules/filters/use-list-filters';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { CompanyExportButton } from '@/modules/reports/export-button';
import { cn } from '@/utils/cn';

import { workforceService } from './workforce.service';
import {
  ComplianceBadge,
  PersonPhoto,
  StatusChip,
  usePersonName,
  usePositionName,
} from './workforce-ui';

/** US-024 FR-1 and PLT-20: the workforce directory. */
export function DirectoryScreen() {
  const t = useTranslations('workforce');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const { user } = useAuth();
  const readOnly = useReadOnly();
  const filters = useListFilters('workforce');
  const { query, key, ready, set } = filters;
  const attention = query.attention === 'true';
  const [paging, setPaging] = useState({ key: '', page: 1 });
  const page = paging.key === key ? paging.page : 1;
  const setPage = (next: number) => setPaging({ key, page: next });
  const positionName = usePositionName();

  const loaded = useLoad<WorkforcePageDto>(
    useCallback(
      () =>
        ready ? workforceService.list({ ...query, page }) : new Promise<never>(() => undefined),
      [ready, query, page],
    ),
    `${String(ready)}${key}#${String(page)}`,
  );
  const summary = useLoad(
    useCallback(() => workforceService.summary(), []),
    'summary',
  );
  const positions = useOptions(
    useCallback(
      () =>
        workforceService
          .listItems('job_position', true)
          .then((items) => items.map((item) => ({ value: item.id, label: positionName(item) }))),
      [positionName],
    ),
  );
  const projects = useOptions(
    useCallback(
      () =>
        searchOptions().then((options) =>
          options.projects.map((p) => ({ value: p.id, label: `${p.code} ${p.name}` })),
        ),
      [],
    ),
  );
  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: 'select',
        name: 'status',
        label: t('fields.status'),
        options: WORKFORCE_STATUSES.map((value) => ({ value, label: t(`status.${value}`) })),
      },
      {
        kind: 'select',
        name: 'category',
        label: t('fields.category'),
        options: WORKFORCE_CATEGORIES.map((value) => ({ value, label: t(`category.${value}`) })),
      },
      { kind: 'select', name: 'position', label: t('fields.jobPosition'), options: positions },
      { kind: 'select', name: 'project', label: t('filterProject'), options: projects, partial: true },
      { kind: 'text', name: 'nationality', label: t('fields.nationality'), chipOnly: true },
      { kind: 'check', name: 'attention', label: t('needsAttention') },
      { kind: 'check', name: 'archived', label: t('showArchived') },
    ],
    [t, positions, projects],
  );
  const canManage = !readOnly && hasPermission(user, 'workforce.manage');
  const data = loaded.status === 'ready' ? loaded.value : null;
  const counts = summary.status === 'ready' ? summary.value : null;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const tile = (
    label: string,
    value: number | undefined,
    active?: boolean,
    toggle?: () => void,
  ) => {
    const body = (
      <>
        <span className="text-2xl font-semibold">{value ?? '—'}</span>
        <span className="text-sm text-muted-foreground">{label}</span>
      </>
    );
    return toggle ? (
      <button
        type="button"
        aria-pressed={active}
        onClick={toggle}
        className={cn(
          'flex min-h-20 flex-col items-start justify-center rounded-xl border px-4 text-start',
          active ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted',
        )}
      >
        {body}
      </button>
    ) : (
      <div className="flex min-h-20 flex-col justify-center rounded-xl border border-border px-4">
        {body}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        {canManage ? (
          <Link href="/workforce/new" className={buttonVariants()}>
            <UserPlus aria-hidden className="size-5" />
            {t('addPerson')}
          </Link>
        ) : null}
      </div>

      <div className="grid grid-cols-3 gap-2">
        {tile(t('total'), counts?.total)}
        {tile(t('active'), counts?.active)}
        {tile(t('needsAttention'), counts?.needsAttention, attention, () => {
          set({ attention: attention ? null : 'true' });
        })}
      </div>

      <FilterBar
        filters={filters}
        defs={defs}
        searchLabel={t('search')}
        actions={
          <CompanyExportButton reportKey="workforce.list" filters={query} total={data?.total} />
        }
      />

      {loaded.status === 'error' ? (
        <Alert tone="danger">{errorMessage(loaded.error)}</Alert>
      ) : !data ? (
        <div className="flex items-center gap-3" role="status">
          <Spinner />
          {tc('loading')}
        </div>
      ) : data.items.length === 0 ? (
        <p className="text-muted-foreground">{Object.keys(query).length > 0 ? t('noMatch') : t('empty')}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {t('resultCount', { count: data.total })}
          </p>
          <ul className="flex flex-col gap-2">
            {data.items.map((row) => (
              <PersonCard key={row.id} row={row} />
            ))}
          </ul>
          {pages > 1 ? (
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                {t('previous')}
              </Button>
              <span className="text-sm text-muted-foreground">{t('pageOf', { page, pages })}</span>
              <Button
                variant="secondary"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                {t('next')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function PersonCard({ row }: { row: WorkforceRowDto }) {
  const t = useTranslations('workforce');
  const positionName = usePositionName();
  const personName = usePersonName();
  const name = personName(row);
  return (
    <li>
      <Link
        href={`/workforce/${row.id}`}
        className="flex items-start gap-3 rounded-xl border border-border p-4 hover:bg-muted"
      >
        <PersonPhoto url={row.photoUrl} name={name} />
        <div className="flex flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <bdi className="font-medium">{name}</bdi>
            {row.employeeId ? (
              <bdi dir="ltr" className="font-mono text-sm text-muted-foreground">
                {row.employeeId}
              </bdi>
            ) : null}
            <StatusChip status={row.status} />
            {row.archived ? (
              <span className="rounded-full bg-muted px-2 text-xs font-medium">
                {t('archivedChip')}
              </span>
            ) : null}
          </div>
          <span className="text-sm text-muted-foreground">
            {positionName(row.position)} · <bdi>{row.employer}</bdi> ·{' '}
            {t(`category.${row.category}`)}
          </span>
          {row.currentProjects.length > 0 ? (
            <span className="text-sm text-muted-foreground">
              {t('onProjects')}{' '}
              {row.currentProjects.map((project, index) => (
                <bdi key={project.id} dir="ltr" className="font-mono">
                  {index > 0 ? ', ' : ''}
                  {project.code}
                </bdi>
              ))}
            </span>
          ) : null}
          <ComplianceBadge compliance={row.compliance} />
        </div>
      </Link>
    </li>
  );
}
