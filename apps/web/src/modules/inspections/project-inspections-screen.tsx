'use client';

import {
  addIsoDays,
  EQUIPMENT_SUBJECT,
  type EquipmentPackItemDto,
  INSPECTION_STATUSES,
  type InspectionCountsDto,
  type InspectionPageDto,
  type TemplateSummaryDto,
  zonedIsoDate,
} from '@hse/shared';
import { CalendarPlus, Play } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { PersonSelect } from '@/modules/actions/person-select';
import { useLoad } from '@/modules/app/use-load';
import { useAuth } from '@/modules/auth/auth-provider';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { readEquipmentPack } from '@/modules/equipment/equipment-offline';
import { FilterBar } from '@/modules/filters/filter-bar';
import { type FilterDef, useOptions, usePeopleOptions, usePlaceDef } from '@/modules/filters/filter-defs';
import { useListFilters } from '@/modules/filters/use-list-filters';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { refreshModulePacks } from '@/modules/offline/offline-profile';
import { useCurrentProject } from '@/modules/projects/project-context';
import { ProjectExportButton } from '@/modules/reports/export-button';
import { useCompany } from '@/modules/tenant/tenant-provider';
import { FormDialog } from '@/modules/workforce/workforce-ui';
import { cn } from '@/utils/cn';

import { InspectionCard, useLocalized } from './inspection-ui';
import { inspectionsService, templatesService } from './inspections.service';

const CHIPS = ['today', 'overdue', 'in_progress', 'to_review'] as const;
const COUNT_OF: Record<(typeof CHIPS)[number], keyof InspectionCountsDto> = {
  today: 'today',
  overdue: 'overdue',
  in_progress: 'inProgress',
  to_review: 'toReview',
};

/** US-033: the project's Inspections tab — counts as filters, cards, plan and start. */
export function ProjectInspectionsScreen() {
  const t = useTranslations('inspections');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const { project } = useCurrentProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [planning, setPlanning] = useState(false);
  const [version, setVersion] = useState(0);
  const filters = useListFilters('inspections', { projectId: project.id });
  const { query, ready, values, set } = filters;
  const filter = values.filter ?? '';
  const key = `${filters.key}#${String(version)}`;
  const [extra, setExtra] = useState<{ key: string; pages: InspectionPageDto[] }>({ key: '', pages: [] });
  const pages = extra.key === key ? extra.pages : [];
  const pick = useLocalized();
  const people = usePeopleOptions();
  const place = usePlaceDef(project.id);
  const templates = useOptions(
    useCallback(
      () =>
        templatesService
          .list()
          .then(({ items }) =>
            items.map((item) => ({ value: item.id, label: pick({ en: item.nameEn, ar: item.nameAr }) })),
          ),
      [pick],
    ),
  );
  const categories = useOptions(
    useCallback(
      () =>
        templatesService
          .categories()
          .then((all) => all.map((c) => ({ value: c.id, label: pick({ en: c.nameEn, ar: c.nameAr }) }))),
      [pick],
    ),
  );
  const defs = useMemo(
    (): FilterDef[] => [
      {
        kind: 'select',
        name: 'filter',
        label: t('show'),
        options: CHIPS.map((value) => ({ value, label: t(`chips.${value}`) })),
        partial: true,
        chipOnly: true,
      },
      {
        kind: 'multi',
        name: 'status',
        label: t('filterStatus'),
        options: INSPECTION_STATUSES.map((value) => ({ value, label: t(`status.${value}`) })),
      },
      { kind: 'dates', label: t('filterDate'), from: 'from', to: 'to', period: true },
      { kind: 'select', name: 'category', label: t('filterCategory'), options: categories, partial: true },
      { kind: 'select', name: 'template', label: t('plan.template'), options: templates, partial: true },
      { kind: 'select', name: 'inspector', label: t('plan.inspector'), options: people, partial: true },
      place,
      { kind: 'select', name: 'subject', label: t('startScreen.equipment'), options: null, chipOnly: true },
      { kind: 'check', name: 'cancelled', label: t('showCancelled') },
    ],
    [t, categories, templates, people, place],
  );

  const loaded = useLoad(
    useCallback(
      () =>
        ready ? inspectionsService.list(project.id, query) : new Promise<never>(() => undefined),
      [project.id, query, ready],
    ),
    `${project.id}?${String(ready)}${key}`,
  );
  const first = loaded.status === 'ready' ? loaded.value : null;
  const items = first ? [first, ...pages].flatMap((page) => page.items) : [];
  const total = first?.total ?? 0;

  const loadMore = () => {
    inspectionsService
      .list(project.id, { ...query, offset: items.length })
      .then((page) => {
        setExtra({ key, pages: [...pages, page] });
      }, () => undefined);
  };

  // `?plan={equipmentId}`: opened from an item's page (Sprint 15).
  const planFor = params.get('plan');
  const closePlan = () => {
    setPlanning(false);
    if (!planFor) return;
    const next = new URLSearchParams(params.toString());
    next.delete('plan');
    router.replace(next.size > 0 ? `${pathname}?${next.toString()}` : pathname);
  };
  const canPlan = Boolean(first?.canPlan) && !readOnly && project.acceptsRecords;
  const canStart = Boolean(first?.canStart) && !readOnly && project.acceptsRecords;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {canStart ? (
          <Link
            href={`/inspections/start?project=${project.id}`}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-primary px-5 font-medium text-white hover:bg-primary/90"
          >
            <Play aria-hidden className="size-5" />
            {t('start')}
          </Link>
        ) : null}
        {canPlan ? (
          <Button variant="secondary" onClick={() => { setPlanning(true); }}>
            <CalendarPlus aria-hidden className="size-5" />
            {t('plan.title')}
          </Button>
        ) : null}
      </div>

      {!project.acceptsRecords && (first?.canStart ?? false) ? <Alert tone="info">{t('notAccepting')}</Alert> : null}

      <FilterBar
        filters={filters}
        defs={defs}
        searchLabel={t('searchLabel')}
        actions={
          <ProjectExportButton reportKey="inspections.list" filters={query} total={first?.total} />
        }
      >
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('show')}>
        {CHIPS.map((chip) => {
          const pressed = filter === chip;
          return (
            <button
              key={chip}
              type="button"
              aria-pressed={pressed}
              onClick={() => { set({ filter: pressed ? null : chip }); }}
              className={cn(
                'inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium',
                pressed ? 'border-primary bg-primary text-white' : 'border-border hover:bg-muted',
              )}
            >
              {t(`chips.${chip}`)}
              {first ? <span className="rounded-full bg-background/20 px-1.5 tabular-nums">{first.counts[COUNT_OF[chip]]}</span> : null}
            </button>
          );
        })}
        <Link
          href={`/projects/${project.id}/inspections/findings`}
          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium hover:bg-muted"
        >
          {t('chips.open_findings')}
          {first ? <span className="tabular-nums">{first.counts.openFindings}</span> : null}
        </Link>
      </div>
      </FilterBar>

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
              <InspectionCard key={item.id} item={item} href={`/projects/${project.id}/inspections/${item.id}`} />
            ))}
          </ul>
          {items.length < total ? (
            <Button variant="secondary" onClick={loadMore}>
              {t('loadMore')}
            </Button>
          ) : null}
        </>
      )}

      {planning || (canPlan && planFor) ? (
        <PlanDialog
          projectId={project.id}
          equipmentId={planFor}
          onClose={closePlan}
          onPlanned={() => {
            closePlan();
            setVersion((v) => v + 1);
          }}
        />
      ) : null}
    </div>
  );
}

/** US-033: plan an inspection for an inspector (Draft). */
function PlanDialog({
  projectId,
  equipmentId,
  onClose,
  onPlanned,
}: {
  projectId: string;
  /** Sprint 15: opened from an item's page. */
  equipmentId: string | null;
  onClose: () => void;
  onPlanned: () => void;
}) {
  const { user } = useAuth();
  const userId = user?.id;
  const equipmentFieldId = useId();
  const [equipment, setEquipment] = useState<EquipmentPackItemDto[]>([]);
  const [chosen, setChosen] = useState(equipmentId ?? '');
  useEffect(() => {
    if (!userId) return;
    void (async () => {
      await refreshModulePacks(userId, projectId, { force: true });
      setEquipment((await readEquipmentPack(userId, projectId))?.items ?? []);
    })();
  }, [userId, projectId]);
  const item = equipment.find((e) => e.id === chosen);
  const t = useTranslations('inspections.plan');
  const ts = useTranslations('inspections.startScreen');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const company = useCompany();
  const pick = useLocalized();
  const templateId = useId();
  const inspectorId = useId();
  const dateId = useId();
  const noteId = useId();
  const [templates, setTemplates] = useState<TemplateSummaryDto[]>([]);
  const [template, setTemplate] = useState('');
  const [inspector, setInspector] = useState('');
  const today = zonedIsoDate(Date.now(), company?.timeZone ?? 'UTC');
  const [plannedOn, setPlannedOn] = useState(addIsoDays(today, 1));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    templatesService.list({ status: 'active' }).then(
      (list) => { setTemplates(list.items.filter((item) => item.currentVersionId)); },
      (failure: unknown) => { setError(errorMessage(failure)); },
    );
  }, [errorMessage]);
  return (
    <FormDialog
      open
      title={t('title')}
      error={error}
      saving={saving}
      submitLabel={t('submit')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (!template || !inspector) {
          setError(t('required'));
          return;
        }
        if (chosen && !item) {
          setError(ts('equipmentMissing'));
          return;
        }
        setSaving(true);
        inspectionsService
          .create(projectId, { mode: 'plan', templateId: template, inspectorId: inspector, plannedOn, note: note.trim() || null, ...(item ? { subject: { module: EQUIPMENT_SUBJECT, id: item.id } } : {}) })
          .then(onPlanned, (failure: unknown) => { setError(errorMessage(failure)); })
          .finally(() => { setSaving(false); });
      }}
    >
      {equipment.length > 0 ? (
        <FormField id={equipmentFieldId} label={ts('equipment')}>
          <Select id={equipmentFieldId} value={chosen} onChange={(e) => { setChosen(e.target.value); }}>
            <option value="">{ts('noEquipment')}</option>
            {equipment.map((e) => (
              <option key={e.id} value={e.id}>{e.code} · {e.name}</option>
            ))}
          </Select>
        </FormField>
      ) : null}
      <FormField id={templateId} label={t('template')}>
        <Select id={templateId} value={template} onChange={(e) => { setTemplate(e.target.value); }}>
          <option value="">{t('chooseTemplate')}</option>
          {[...templates]
            .sort((a, b) => Number(item?.templateIds.includes(b.id) ?? false) - Number(item?.templateIds.includes(a.id) ?? false))
            .map((row) => (
              <option key={row.id} value={row.id}>{pick({ en: row.nameEn, ar: row.nameAr })}</option>
            ))}
        </Select>
      </FormField>
      <FormField id={inspectorId} label={t('inspector')}>
        <PersonSelect id={inspectorId} projectId={projectId} value={inspector} onChange={(id) => { setInspector(id); }} />
      </FormField>
      <FormField id={dateId} label={t('plannedOn')}>
        <Input id={dateId} type="date" min={today} value={plannedOn} onChange={(e) => { setPlannedOn(e.target.value); }} />
      </FormField>
      <FormField id={noteId} label={t('note')}>
        <Textarea id={noteId} value={note} maxLength={2000} onChange={(e) => { setNote(e.target.value); }} />
      </FormField>
    </FormDialog>
  );
}
