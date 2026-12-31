'use client';

import {
  EQUIPMENT_FILTERS,
  type EquipmentCountsDto,
  type EquipmentFilter,
  type EquipmentPageDto,
} from '@hse/shared';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, useOptions } from '@/modules/filters/filter-defs';
import { searchOptions } from '@/modules/filters/filters.service';
import { useListFilters } from '@/modules/filters/use-list-filters';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useCurrentProject } from '@/modules/projects/project-context';
import { CompanyExportButton, ProjectExportButton } from '@/modules/reports/export-button';
import { cn } from '@/utils/cn';

import { equipmentService } from './equipment.service';
import { AddEquipmentDialog } from './equipment-forms';
import { EquipmentCard } from './equipment-ui';

const COUNT_OF: Record<EquipmentFilter, keyof EquipmentCountsDto> = {
  unavailable: 'unavailable',
  overdue: 'overdue',
  due_soon: 'dueSoon',
  certificates: 'certificates',
};

/** Counts as filters, search, and cards: the same list for a project and for the company. */
function EquipmentList({
  projectId,
  hrefOf,
}: {
  projectId: string | null;
  hrefOf: (id: string) => string;
}) {
  const t = useTranslations('equipment.list');
  const errorMessage = useErrorMessage();
  const tr = useTranslations('equipment.register');
  const pick = useLocalized();
  const filters = useListFilters('equipment', { projectId });
  const { query, ready, values, set } = filters;
  const filter = EQUIPMENT_FILTERS.find((f) => f === values.filter) ?? null;
  const categories = useOptions(
    useCallback(
      () =>
        equipmentService
          .options(projectId)
          .then((options) =>
            options.categories.map((c) => ({ value: c.id, label: pick({ en: c.nameEn, ar: c.nameAr }) })),
          ),
      [projectId, pick],
    ),
  );
  const projects = useOptions(
    useCallback(
      () =>
        projectId
          ? Promise.resolve([])
          : searchOptions().then((options) =>
              options.projects.map((p) => ({ value: p.id, label: `${p.code} ${p.name}` })),
            ),
      [projectId],
    ),
  );
  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: 'select',
        name: 'filter',
        label: t('show'),
        options: EQUIPMENT_FILTERS.map((value) => ({ value, label: t(`filters.${value}`) })),
        chipOnly: true,
      },
      { kind: 'select', name: 'category', label: tr('category'), options: categories, partial: true },
      ...(projectId
        ? []
        : ([
            { kind: 'select', name: 'project', label: tr('project'), options: projects, partial: true },
            { kind: 'check', name: 'unassigned', label: tr('unassigned') },
            { kind: 'check', name: 'retired', label: tr('retired') },
          ] satisfies FilterDef[])),
    ],
    [t, tr, categories, projects, projectId],
  );
  const [page, setPage] = useState<EquipmentPageDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ready) return;
    const state = { gone: false };
    equipmentService.list(projectId, query).then(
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
  }, [projectId, ready, query, errorMessage]);

  const chip = (value: EquipmentFilter | null, label: string, count: number | undefined) => (
    <button
      key={label}
      type="button"
      aria-pressed={filter === value}
      onClick={() => set({ filter: value })}
      className={cn(
        'inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium',
        filter === value ? 'border-primary bg-primary text-white' : 'border-border hover:bg-muted',
      )}
    >
      {label}
      {count === undefined ? null : <span className="tabular-nums">{count}</span>}
    </button>
  );

  return (
    <>
      <FilterBar
        filters={filters}
        defs={defs}
        searchLabel={t('search')}
        actions={
          projectId ? (
            <ProjectExportButton reportKey="equipment.list" filters={query} total={page?.total} />
          ) : (
            <CompanyExportButton reportKey="equipment.register" filters={query} total={page?.total} />
          )
        }
      >
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('show')}>
        {chip(null, t('filters.all'), page?.counts.all)}
        {EQUIPMENT_FILTERS.map((f) => chip(f, t(`filters.${f}`), page?.counts[COUNT_OF[f]]))}
      </div>
      </FilterBar>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!page ? (
        error ? null : (
          <Spinner />
        )
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{Object.keys(query).length > 0 ? t('noMatch') : t('empty')}</p>
      ) : (
        <>
          <ul className="grid gap-3 lg:grid-cols-2">
            {page.items.map((item) => (
              <EquipmentCard
                key={item.id}
                item={item}
                href={hrefOf(item.id)}
                showProjects={projectId === null}
              />
            ))}
          </ul>
          {page.items.length < page.total ? (
            <Button
              variant="secondary"
              onClick={() => {
                equipmentService
                  .list(projectId, {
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
    </>
  );
}

/** PLT-40: the project's Equipment tab. */
export function ProjectEquipmentScreen() {
  const t = useTranslations('equipment.list');
  const readOnly = useReadOnly();
  const router = useRouter();
  const { project } = useCurrentProject();
  const [adding, setAdding] = useState(false);
  if (!project.myPermissions.includes('projects.equipment.view'))
    return <p className="text-muted-foreground">{t('noAccess')}</p>;
  const canAdd =
    project.myPermissions.includes('projects.equipment.manage') &&
    project.acceptsRecords &&
    !readOnly;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold">{t('title')}</h2>
        {canAdd ? (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-5" />
            {t('add')}
          </Button>
        ) : null}
      </div>
      <EquipmentList
        projectId={project.id}
        hrefOf={(id) => `/projects/${project.id}/equipment/${id}`}
      />
      {adding ? (
        <AddEquipmentDialog
          projectId={project.id}
          onClose={() => setAdding(false)}
          onAdded={(item) => router.push(`/projects/${project.id}/equipment/${item.id}`)}
        />
      ) : null}
    </div>
  );
}

/** O-283: every item of the company, for `equipment.manage`. */
export function EquipmentRegisterScreen() {
  const t = useTranslations('equipment.register');
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="text-muted-foreground">{t('intro')}</p>
      <EquipmentList
        projectId={null}
        hrefOf={(id) => `/equipment/${id}`}
      />
    </div>
  );
}
