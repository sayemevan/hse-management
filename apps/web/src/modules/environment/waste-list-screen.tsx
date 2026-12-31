'use client';

import { WASTE_TREATMENTS, type WastePageDto } from '@hse/shared';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, useOptions } from '@/modules/filters/filter-defs';
import { useListFilters } from '@/modules/filters/use-list-filters';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useCurrentProject } from '@/modules/projects/project-context';
import { ProjectExportButton } from '@/modules/reports/export-button';
import { cn } from '@/utils/cn';

import { wasteService } from './environment.service';
import { WasteFormDialog } from './waste-form';
import { Totals, WasteCard } from './waste-ui';

/** US-103: the register with its filters (in the URL) and the totals per unit. */
export function WasteListScreen() {
  const t = useTranslations('environment.waste');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const pick = useLocalized();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { project } = useCurrentProject();
  const filters = useListFilters('waste', { projectId: project.id });
  const { query, ready, set } = filters;
  const types = useOptions(
    useCallback(
      () =>
        wasteService
          .options(project.id)
          .then((options) =>
            options.types.map((x) => ({ value: x.id, label: pick({ en: x.nameEn, ar: x.nameAr }) })),
          ),
      [project.id, pick],
    ),
  );
  const defs = useMemo(
    (): FilterDef[] => [
      { kind: 'dates', label: t('date'), from: 'from', to: 'to', period: true },
      { kind: 'select', name: 'type', label: t('form.type'), options: types, partial: true },
      {
        kind: 'select',
        name: 'treatment',
        label: t('form.treatment'),
        options: WASTE_TREATMENTS.map((value) => ({ value, label: t(`treatments.${value}`) })),
      },
      {
        kind: 'select',
        name: 'hazardous',
        label: t('hazardousFilter'),
        options: [
          { value: 'true', label: t('hazardous') },
          { value: 'false', label: t('notHazardous') },
        ],
      },
      {
        kind: 'select',
        name: 'proof',
        label: t('show'),
        options: [{ value: 'missing', label: t('proofMissing') }],
        chipOnly: true,
      },
      { kind: 'check', name: 'voided', label: t('showVoided') },
    ],
    [t, types],
  );
  const [page, setPage] = useState<WastePageDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const adding = params.get('new') === 'true';
  const setAdding = (on: boolean) => {
    const next = new URLSearchParams(params.toString());
    if (on) next.set('new', 'true');
    else next.delete('new');
    router.replace(next.size > 0 ? `${pathname}?${next.toString()}` : pathname);
  };

  useEffect(() => {
    if (!ready) return;
    const state = { gone: false };
    wasteService.list(project.id, query).then(
      (next) => {
        if (state.gone) return;
        setPage(next);
        setError(null);
      },
      (failure: unknown) => {
        if (!state.gone) setError(errorMessage(failure));
      },
    );
    return () => {
      state.gone = true;
    };
  }, [project.id, ready, query, errorMessage]);

  const proof = query.proof === 'missing';
  const chip = (label: string, count: number | undefined, on: boolean, value: string | null) => (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => set({ proof: value })}
      className={cn(
        'inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium',
        on ? 'border-primary bg-primary text-white' : 'border-border hover:bg-muted',
      )}
    >
      {label}
      {count === undefined ? null : <span className="tabular-nums">{count}</span>}
    </button>
  );
  const canRecord = Boolean(page?.canRecord) && !readOnly;

  return (
    <div className="flex flex-col gap-4">
      <Link href={`/projects/${project.id}/environment`} className="text-sm text-primary hover:underline">
        {t('back')}
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold">{t('title')}</h2>
        {canRecord ? (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-5" />
            {t('new')}
          </Button>
        ) : null}
      </div>
      <FilterBar
        filters={filters}
        defs={defs}
        searchLabel={t('search')}
        actions={
          <ProjectExportButton reportKey="waste.register" filters={query} total={page?.total} />
        }
      >
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('show')}>
        {chip(t('all'), page?.counts.all, !proof, null)}
        {chip(t('proofMissing'), page?.counts.proofMissing, proof, 'missing')}
      </div>
      </FilterBar>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!page ? (
        error ? null : (
          <Spinner />
        )
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <>
          {page.totals.length > 0 ? (
            <p className="flex flex-wrap gap-2">
              {t('totals')}
              <Totals totals={page.totals} />
            </p>
          ) : null}
          <ul className="grid gap-3 lg:grid-cols-2">
            {page.items.map((item) => (
              <WasteCard key={item.id} item={item} projectId={project.id} />
            ))}
          </ul>
          {page.items.length < page.total ? (
            <Button
              variant="secondary"
              onClick={() => {
                wasteService
                  .list(project.id, {
                    ...query,
                    offset: page.items.length,
                  })
                  .then(
                    (next) => setPage({ ...next, items: [...page.items, ...next.items] }),
                    (failure: unknown) => setError(errorMessage(failure)),
                  );
              }}
            >
              {t('more')}
            </Button>
          ) : null}
        </>
      )}
      {adding && canRecord ? (
        <WasteFormDialog
          projectId={project.id}
          record={null}
          onClose={() => setAdding(false)}
          onSaved={(saved, fileFailed) =>
            router.push(
              `/projects/${project.id}/environment/waste/${saved.id}${fileFailed ? '?file=failed' : ''}`,
            )
          }
        />
      ) : null}
    </div>
  );
}
