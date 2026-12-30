'use client';

import {
  EQUIPMENT_CERTIFICATE_TYPES,
  EQUIPMENT_LIMITS,
  type EquipmentCategoryDto,
  type EquipmentCertificateType,
  type EquipmentDefaultSchedule,
  type EquipmentSettingsDto,
} from '@hse/shared';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { equipmentSettingsService } from './equipment.service';
import { IntervalFields, intervalValid } from './equipment-forms';
import { useIntervalText } from './equipment-ui';

/** US-095 (O-264): categories with their default schedules and required certificates. */
export function EquipmentSettingsScreen() {
  const t = useTranslations('equipment.settings');
  const tt = useTranslations('equipment.certificates.type');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const pick = useLocalized();
  const interval = useIntervalText();
  const [data, setData] = useState<EquipmentSettingsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<EquipmentCategoryDto | 'new' | null>(null);
  const load = useCallback(() => {
    equipmentSettingsService
      .get()
      .then(setData, (failure: unknown) => setError(errorMessage(failure)));
  }, [errorMessage]);
  useEffect(load, [load]);
  const templateName = (id: string) => {
    const template = data?.templates.find((x) => x.id === id);
    return template ? pick({ en: template.nameEn, ar: template.nameAr }) : t('templateRetired');
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        {!readOnly && data ? (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden className="size-5" />
            {t('new')}
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground">{t('intro')}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!data ? (
        error ? null : (
          <Spinner />
        )
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {data.categories.map((category) => (
            <li key={category.id}>
              <Card className="flex h-full flex-col gap-2 p-4">
                <h2 className="font-semibold">
                  {pick({ en: category.nameEn, ar: category.nameAr })}
                  {category.status === 'retired' ? (
                    <span className="ms-2 text-sm font-normal text-muted-foreground">
                      {t('retired')}
                    </span>
                  ) : null}
                </h2>
                <span className="text-sm text-muted-foreground">
                  {t('count', { count: category.equipmentCount })}
                </span>
                {category.defaultSchedules.map((s) => (
                  <span key={s.templateId} className="text-sm">
                    {templateName(s.templateId)}
                    {' · '}
                    {interval(s.unit, s.count)}
                  </span>
                ))}
                {category.requiredCertificates.length > 0 ? (
                  <span className="text-sm">
                    {t('needs', {
                      list: category.requiredCertificates.map((c) => tt(c)).join(' · '),
                    })}
                  </span>
                ) : null}
                {!readOnly ? (
                  <div className="mt-auto flex gap-2 pt-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditing(category)}>
                      {t('edit')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        equipmentSettingsService
                          .setStatus(
                            category.id,
                            category.status === 'active' ? 'retired' : 'active',
                          )
                          .then(load, (failure: unknown) => setError(errorMessage(failure)));
                      }}
                    >
                      {category.status === 'active' ? t('retire') : t('reactivate')}
                    </Button>
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
      {editing && data ? (
        <CategoryDialog
          category={editing === 'new' ? null : editing}
          data={data}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function CategoryDialog({
  category,
  data,
  onClose,
  onSaved,
}: {
  category: EquipmentCategoryDto | null;
  data: EquipmentSettingsDto;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('equipment.settings');
  const tt = useTranslations('equipment.certificates.type');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const pick = useLocalized();
  const ids = useId();
  const [en, setEn] = useState(category?.nameEn ?? '');
  const [ar, setAr] = useState(category?.nameAr ?? '');
  const [schedules, setSchedules] = useState<EquipmentDefaultSchedule[]>(
    category?.defaultSchedules ?? [],
  );
  const [required, setRequired] = useState<EquipmentCertificateType[]>(
    category?.requiredCertificates ?? [],
  );
  const [emergency, setEmergency] = useState(category?.emergency ?? false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const free = data.templates.filter((x) => !schedules.some((s) => s.templateId === x.id));
  return (
    <FormDialog
      open
      title={category ? t('edit') : t('new')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if ((!en.trim() && !ar.trim()) || schedules.some((s) => !intervalValid(s))) {
          setError(t('missing'));
          return;
        }
        setSaving(true);
        const body = {
          nameEn: en,
          nameAr: ar,
          defaultSchedules: schedules,
          requiredCertificates: required,
          emergency,
        };
        (category
          ? equipmentSettingsService.update(category.id, body)
          : equipmentSettingsService.create(body)
        )
          .then(onSaved, (failure: unknown) => setError(errorMessage(failure)))
          .finally(() => setSaving(false));
      }}
    >
      <FormField id={`${ids}-en`} label={t('nameEn')}>
        <Input
          id={`${ids}-en`}
          dir="ltr"
          value={en}
          maxLength={EQUIPMENT_LIMITS.categoryNameMax}
          onChange={(e) => setEn(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-ar`} label={t('nameAr')}>
        <Input
          id={`${ids}-ar`}
          dir="rtl"
          value={ar}
          maxLength={EQUIPMENT_LIMITS.categoryNameMax}
          onChange={(e) => setAr(e.target.value)}
        />
      </FormField>
      <div className="flex flex-col gap-1">
        <Checkbox
          id={`${ids}-emergency`}
          label={t('emergency')}
          checked={emergency}
          onChange={(e) => setEmergency(e.target.checked)}
        />
        <p className="text-sm text-muted-foreground">{t('emergencyHint')}</p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-medium">{t('schedules')}</legend>
        <p className="text-sm text-muted-foreground">{t('schedulesHint')}</p>
        {schedules.map((s) => {
          const template = data.templates.find((x) => x.id === s.templateId);
          return (
            <div
              key={s.templateId}
              className="flex flex-col gap-2 rounded-lg border border-border p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  {template
                    ? pick({ en: template.nameEn, ar: template.nameAr })
                    : t('templateRetired')}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setSchedules((all) => all.filter((x) => x.templateId !== s.templateId))
                  }
                >
                  {tc('remove')}
                </Button>
              </div>
              <IntervalFields
                value={s}
                onChange={(v) =>
                  setSchedules((all) =>
                    all.map((x) => (x.templateId === s.templateId ? { ...x, ...v } : x)),
                  )
                }
              />
            </div>
          );
        })}
        {schedules.length < EQUIPMENT_LIMITS.defaultSchedulesMax && free.length > 0 ? (
          <Select
            aria-label={t('addSchedule')}
            value=""
            onChange={(e) => {
              if (e.target.value)
                setSchedules((all) => [
                  ...all,
                  { templateId: e.target.value, unit: 'month', count: 1, noticeDays: 7 },
                ]);
            }}
          >
            <option value="">{t('addSchedule')}</option>
            {free.map((x) => (
              <option key={x.id} value={x.id}>
                {pick({ en: x.nameEn, ar: x.nameAr })}
              </option>
            ))}
          </Select>
        ) : null}
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-medium">{t('required')}</legend>
        {EQUIPMENT_CERTIFICATE_TYPES.filter((x) => x !== 'other').map((type) => (
          <Checkbox
            key={type}
            id={`${ids}-${type}`}
            label={tt(type)}
            checked={required.includes(type)}
            onChange={(e) =>
              setRequired((all) =>
                e.target.checked ? [...all, type] : all.filter((x) => x !== type),
              )
            }
          />
        ))}
      </fieldset>
    </FormDialog>
  );
}
