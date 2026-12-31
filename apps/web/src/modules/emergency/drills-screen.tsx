'use client';

import { DRILL_STATUSES, DRILL_TYPES, type DrillPageDto } from '@hse/shared';
import { CalendarPlus, ClipboardCheck } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useCurrentProject } from '@/modules/projects/project-context';
import { ProjectExportButton } from '@/modules/reports/export-button';

import { DrillFormDialog } from './drill-form';
import { BackTo, DrillCard, NextDrills } from './emergency-ui';
import { drillsService } from './emergency.service';

/** US-109: the drill register with what is due next. */
export function DrillsScreen() {
  const t = useTranslations('emergency.drills');
  const te = useTranslations('emergency');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { project } = useCurrentProject();
  const [form, setForm] = useState<'plan' | 'record' | null>(null);
  const [more, setMore] = useState<{ key: string; pages: DrillPageDto[] }>({ key: '', pages: [] });
  const key = params.toString();
  const filters = Object.fromEntries(
    ['type', 'status', 'from', 'to', 'cancelled'].map((name) => [name, params.get(name)]),
  );
  const loaded = useLoad(
    useCallback(
      () => drillsService.list(project.id, filters),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` covers the filters
      [project.id, key],
    ),
    `${project.id}?${key}`,
  );
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(key);
    if (value) next.set(name, value);
    else next.delete(name);
    router.replace(next.size > 0 ? `${pathname}?${next.toString()}` : pathname);
  };
  const first = loaded.status === 'ready' ? loaded.value : null;
  const items = first ? [first, ...(more.key === key ? more.pages : [])].flatMap((p) => p.items) : [];
  return (
    <div className="flex flex-col gap-4">
      <BackTo href={`/projects/${project.id}/emergency`}>{te('back')}</BackTo>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-xl font-semibold">{t('title')}</h2>
        {first && !readOnly ? (
          <div className="flex flex-wrap gap-2">
            {first.canPlan ? (
              <Button onClick={() => setForm('plan')}>
                <CalendarPlus aria-hidden className="size-5" />
                {t('form.plan')}
              </Button>
            ) : null}
            {first.canRecord ? (
              <Button variant="secondary" onClick={() => setForm('record')}>
                <ClipboardCheck aria-hidden className="size-5" />
                {t('form.record')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {first ? <NextDrills next={first.next} /> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Select aria-label={t('form.type')} value={filters.type ?? ''} onChange={(e) => set('type', e.target.value)}>
          <option value="">{t('anyType')}</option>
          {DRILL_TYPES.map((x) => (
            <option key={x} value={x}>
              {t(`type.${x}`)}
            </option>
          ))}
        </Select>
        <Select aria-label={t('statusLabel')} value={filters.status ?? ''} onChange={(e) => set('status', e.target.value)}>
          <option value="">{t('anyStatus')}</option>
          {DRILL_STATUSES.map((x) => (
            <option key={x} value={x}>
              {t(`status.${x}`)}
            </option>
          ))}
        </Select>
        {(['from', 'to'] as const).map((name) => (
          <label key={name} className="flex items-center gap-2 text-sm">
            <span className="min-w-8">{t(name)}</span>
            <Input
              type="date"
              dir="ltr"
              value={filters[name] ?? ''}
              onChange={(e) => set(name, e.target.value)}
            />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {first?.canRecord || first?.canPlan ? (
          <Checkbox
            id="drills-cancelled"
            label={t('showCancelled')}
            checked={filters.cancelled === 'true'}
            onChange={(e) => set('cancelled', e.target.checked ? 'true' : '')}
          />
        ) : null}
        <ProjectExportButton reportKey="drills.register" filters={filters} total={first?.total} />
      </div>
      {loaded.status === 'error' ? <Alert tone="danger">{errorMessage(loaded.error)}</Alert> : null}
      {loaded.status === 'loading' ? <Spinner /> : null}
      {first && items.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      <ul className="grid gap-3 lg:grid-cols-2">
        {items.map((drill) => (
          <li key={drill.id}>
            <DrillCard drill={drill} projectId={project.id} />
          </li>
        ))}
      </ul>
      {first && items.length < first.total ? (
        <Button
          variant="secondary"
          onClick={() => {
            void drillsService.list(project.id, { ...filters, offset: items.length }).then(
              (page) =>
                setMore((m) => ({ key, pages: m.key === key ? [...m.pages, page] : [page] })),
              () => undefined,
            );
          }}
        >
          {te('more')}
        </Button>
      ) : null}
      {form ? (
        <DrillFormDialog
          projectId={project.id}
          mode={form}
          drill={null}
          canManage={first?.canPlan ?? false}
          onClose={() => setForm(null)}
          onSaved={(drill) => router.push(`/projects/${project.id}/emergency/drills/${drill.id}`)}
        />
      ) : null}
    </div>
  );
}
