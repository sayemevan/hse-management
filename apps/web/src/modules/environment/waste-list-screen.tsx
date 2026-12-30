'use client';

import { WASTE_TREATMENTS, type WastePageDto, type WasteTypeDto } from '@hse/shared';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useCurrentProject } from '@/modules/projects/project-context';
import { cn } from '@/utils/cn';

import { wasteService } from './environment.service';
import { WasteFormDialog } from './waste-form';
import { Totals, WasteCard } from './waste-ui';

const FILTERS = ['from', 'to', 'type', 'hazardous', 'treatment', 'proof', 'voided'] as const;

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
  const [search, setSearch] = useState('');
  const [types, setTypes] = useState<WasteTypeDto[]>([]);
  const [page, setPage] = useState<WastePageDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const adding = params.get('new') === 'true';
  const key = JSON.stringify(Object.fromEntries(FILTERS.map((name) => [name, params.get(name)])));

  const set = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [name, value] of Object.entries(changes)) {
        if (value) next.set(name, value);
        else next.delete(name);
      }
      router.replace(next.size > 0 ? `${pathname}?${next.toString()}` : pathname);
    },
    [params, pathname, router],
  );

  useEffect(() => {
    wasteService.options(project.id).then(
      (options) => setTypes(options.types),
      () => undefined,
    );
  }, [project.id]);
  useEffect(() => {
    const state = { gone: false };
    const timer = window.setTimeout(
      () => {
        wasteService
          .list(project.id, { ...(JSON.parse(key) as object), search: search.trim() })
          .then(
            (next) => {
              if (state.gone) return;
              setPage(next);
              setError(null);
            },
            (failure: unknown) => {
              if (!state.gone) setError(errorMessage(failure));
            },
          );
      },
      search ? 250 : 0,
    );
    return () => {
      state.gone = true;
      window.clearTimeout(timer);
    };
  }, [project.id, key, search, errorMessage]);

  const proof = params.get('proof') === 'missing';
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
          <Button onClick={() => set({ new: 'true' })}>
            <Plus aria-hidden className="size-5" />
            {t('new')}
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('show')}>
        {chip(t('all'), page?.counts.all, !proof, null)}
        {chip(t('proofMissing'), page?.counts.proofMissing, proof, 'missing')}
      </div>
      <Input
        type="search"
        aria-label={t('search')}
        placeholder={t('search')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <details className="rounded-xl border border-border p-4">
        <summary className="cursor-pointer font-medium">{t('filters')}</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-2 text-sm font-medium">
            {t('from')}
            <Input
              type="date"
              dir="ltr"
              value={params.get('from') ?? ''}
              onChange={(e) => set({ from: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium">
            {t('to')}
            <Input
              type="date"
              dir="ltr"
              value={params.get('to') ?? ''}
              onChange={(e) => set({ to: e.target.value })}
            />
          </label>
          <Select
            aria-label={t('form.type')}
            value={params.get('type') ?? ''}
            onChange={(e) => set({ type: e.target.value })}
          >
            <option value="">{t('anyType')}</option>
            {types.map((x) => (
              <option key={x.id} value={x.id}>
                {pick({ en: x.nameEn, ar: x.nameAr })}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t('form.treatment')}
            value={params.get('treatment') ?? ''}
            onChange={(e) => set({ treatment: e.target.value })}
          >
            <option value="">{t('anyTreatment')}</option>
            {WASTE_TREATMENTS.map((x) => (
              <option key={x} value={x}>
                {t(`treatments.${x}`)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t('hazardous')}
            value={params.get('hazardous') ?? ''}
            onChange={(e) => set({ hazardous: e.target.value })}
          >
            <option value="">{t('anyHazard')}</option>
            <option value="true">{t('hazardous')}</option>
            <option value="false">{t('notHazardous')}</option>
          </Select>
          <Checkbox
            id="waste-voided"
            label={t('showVoided')}
            checked={params.get('voided') === 'true'}
            onChange={(e) => set({ voided: e.target.checked ? 'true' : null })}
          />
        </div>
      </details>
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
                    ...(JSON.parse(key) as object),
                    search: search.trim(),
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
          onClose={() => set({ new: null })}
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
