'use client';

import type { EmergencyEquipmentDto } from '@hse/shared';
import { MapPin, Plus } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useLoad } from '@/modules/app/use-load';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { AddEquipmentDialog } from '@/modules/equipment/equipment-forms';
import { AvailabilityBadge, EquipmentCode, Warnings } from '@/modules/equipment/equipment-ui';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useCurrentProject } from '@/modules/projects/project-context';

import { BackTo } from './emergency-ui';
import { emergencyService } from './emergency.service';

/** US-108: where the emergency equipment is, area by area. */
export function EmergencyEquipmentScreen() {
  const t = useTranslations('emergency.equipment');
  const te = useTranslations('emergency');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const pick = useLocalized();
  const { calendarDate } = useDateFormat();
  const { project } = useCurrentProject();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [adding, setAdding] = useState(false);
  const category = params.get('category') ?? '';
  const attention = params.get('attention') === 'true';
  const loaded = useLoad<EmergencyEquipmentDto>(
    useCallback(
      () => emergencyService.equipment(project.id, { category, attention }),
      [project.id, category, attention],
    ),
    `${project.id}?${category}&${String(attention)}`,
  );
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(name, value);
    else next.delete(name);
    router.replace(next.size > 0 ? `${pathname}?${next.toString()}` : pathname);
  };
  const data = loaded.status === 'ready' ? loaded.value : null;
  return (
    <div className="flex flex-col gap-4">
      <BackTo href={`/projects/${project.id}/emergency`}>{te('back')}</BackTo>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{t('title')}</h2>
        {data?.canAdd && !readOnly ? (
          <Button onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-5" />
            {t('add')}
          </Button>
        ) : null}
      </div>
      {data ? <p>{t('counts', { ...data.counts })}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2 sm:items-center">
        <Select aria-label={t('category')} value={category} onChange={(e) => set('category', e.target.value)}>
          <option value="">{t('anyCategory')}</option>
          {(data?.categories ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {pick({ en: c.nameEn, ar: c.nameAr })}
            </option>
          ))}
        </Select>
        <Checkbox
          id="emergency-attention"
          label={t('attention')}
          checked={attention}
          onChange={(e) => set('attention', e.target.checked ? 'true' : '')}
        />
      </div>
      {loaded.status === 'error' ? <Alert tone="danger">{errorMessage(loaded.error)}</Alert> : null}
      {loaded.status === 'loading' ? <Spinner /> : null}
      {data && data.groups.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
      {data?.groups.map((group) => (
        <section key={group.areaId ?? 'none'} className="flex flex-col gap-2">
          <h3 className="font-semibold">{group.areaName ? <bdi>{group.areaName}</bdi> : t('noPlace')}</h3>
          <ul className="grid gap-3 lg:grid-cols-2">
            {group.items.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/projects/${project.id}/equipment/${item.id}`}
                  className="flex h-full flex-col gap-2 rounded-xl border border-border p-4 hover:bg-muted/50"
                >
                  <span className="flex items-center gap-2 text-lg font-semibold">
                    <MapPin aria-hidden className="size-5 shrink-0" />
                    {item.placeName ? <bdi>{item.placeName}</bdi> : t('noPlace')}
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <EquipmentCode>{item.code}</EquipmentCode>
                    <bdi className="font-medium">{item.name}</bdi>
                    <AvailabilityBadge value={item.availability} />
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {pick({ en: item.category.nameEn, ar: item.category.nameAr })}
                    {' · '}
                    {item.lastPassedOn
                      ? t('lastPassed', { date: calendarDate(item.lastPassedOn) })
                      : t('neverPassed')}
                  </span>
                  <Warnings warnings={item.warnings} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {adding ? (
        <AddEquipmentDialog
          projectId={project.id}
          emergency
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            loaded.reload();
          }}
        />
      ) : null}
    </div>
  );
}
