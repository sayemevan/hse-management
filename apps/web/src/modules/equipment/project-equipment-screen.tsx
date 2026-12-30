'use client';

import {
  EQUIPMENT_FILTERS,
  type EquipmentCountsDto,
  type EquipmentFilter,
  type EquipmentPageDto,
  type EquipmentSettingsDto,
} from '@hse/shared';
import { Plus } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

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
  extra,
  hrefOf,
  children,
}: {
  projectId: string | null;
  extra: Record<string, unknown>;
  hrefOf: (id: string) => string;
  children?: React.ReactNode;
}) {
  const t = useTranslations('equipment.list');
  const errorMessage = useErrorMessage();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const asked = params.get('filter');
  const filter = EQUIPMENT_FILTERS.find((f) => f === asked) ?? null;
  const [search, setSearch] = useState('');
  const [page, setPage] = useState<EquipmentPageDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const extraKey = JSON.stringify(extra);

  useEffect(() => {
    const state = { gone: false };
    const timer = window.setTimeout(
      () => {
        equipmentService
          .list(projectId, { filter, search: search.trim(), ...(JSON.parse(extraKey) as object) })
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
  }, [projectId, filter, search, extraKey, errorMessage]);

  const show = (next: EquipmentFilter | null) => {
    router.replace(next ? `${pathname}?filter=${next}` : pathname);
  };
  const chip = (value: EquipmentFilter | null, label: string, count: number | undefined) => (
    <button
      key={label}
      type="button"
      aria-pressed={filter === value}
      onClick={() => show(value)}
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
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('show')}>
        {chip(null, t('filters.all'), page?.counts.all)}
        {EQUIPMENT_FILTERS.map((f) => chip(f, t(`filters.${f}`), page?.counts[COUNT_OF[f]]))}
      </div>
      <Input
        type="search"
        aria-label={t('search')}
        placeholder={t('search')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {children}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!page ? (
        error ? null : (
          <Spinner />
        )
      ) : page.items.length === 0 ? (
        <p className="text-muted-foreground">{filter || search ? t('noMatch') : t('empty')}</p>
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
                    filter,
                    search: search.trim(),
                    ...extra,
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
        extra={{}}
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
  const pick = useLocalized();
  const [options, setOptions] = useState<EquipmentSettingsDto | null>(null);
  const [category, setCategory] = useState('');
  const [unassigned, setUnassigned] = useState(false);
  const [retired, setRetired] = useState(false);
  useEffect(() => {
    equipmentService.options(null).then(setOptions, () => undefined);
  }, []);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="text-muted-foreground">{t('intro')}</p>
      <EquipmentList
        projectId={null}
        extra={{ category, unassigned, retired }}
        hrefOf={(id) => `/equipment/${id}`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Select
            aria-label={t('category')}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">{t('anyCategory')}</option>
            {(options?.categories ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {pick({ en: c.nameEn, ar: c.nameAr })}
              </option>
            ))}
          </Select>
          <Checkbox
            id="unassigned"
            label={t('unassigned')}
            checked={unassigned}
            onChange={(e) => setUnassigned(e.target.checked)}
          />
          <Checkbox
            id="retired"
            label={t('retired')}
            checked={retired}
            onChange={(e) => setRetired(e.target.checked)}
          />
        </div>
      </EquipmentList>
    </div>
  );
}
