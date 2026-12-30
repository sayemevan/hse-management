'use client';

import { WASTE_LIMITS, WASTE_UNITS, type WasteTypeDto, type WasteUnit } from '@hse/shared';
import { AlertTriangle, ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useSave } from '@/modules/app/use-save';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { SmallChip, useLocalized } from '@/modules/inspections/inspection-ui';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { wasteTypesService } from './environment.service';

/** O-292: the company's waste types. */
export function EnvironmentSettingsScreen() {
  const t = useTranslations('environment.settings');
  const tw = useTranslations('environment.waste');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const pick = useLocalized();
  const [types, setTypes] = useState<WasteTypeDto[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [editing, setEditing] = useState<WasteTypeDto | 'new' | null>(null);
  const { error, saving, run } = useSave();
  const load = useCallback(() => {
    wasteTypesService.list().then(setTypes, (failure: unknown) => setFailed(errorMessage(failure)));
  }, [errorMessage]);
  useEffect(load, [load]);

  if (!types) return failed ? <Alert tone="danger">{failed}</Alert> : <Spinner />;
  const move = (type: WasteTypeDto, position: number) =>
    run(
      wasteTypesService.update(type.id, {
        nameEn: type.nameEn,
        nameAr: type.nameAr,
        hazardous: type.hazardous,
        unit: type.unit,
        position,
      }),
      load,
    );
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        {!readOnly && types.length < WASTE_LIMITS.typesMax ? (
          <Button onClick={() => setEditing('new')}>
            <Plus aria-hidden className="size-5" />
            {t('new')}
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground">{t('intro')}</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
        {types.map((type, index) => {
          const name = pick({ en: type.nameEn, ar: type.nameAr });
          return (
            <li key={type.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex flex-col items-start gap-1">
                <span className="font-medium">
                  {name}
                  {type.status === 'retired' ? (
                    <span className="ms-2 text-sm font-normal text-muted-foreground">{t('retired')}</span>
                  ) : null}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  {tw(`units.${type.unit}`)}
                  {type.hazardous ? (
                    <SmallChip icon={AlertTriangle} tone="warning">
                      {tw('hazardous')}
                    </SmallChip>
                  ) : null}
                </span>
              </span>
              {!readOnly ? (
                <span className="flex flex-wrap gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={saving || index === 0}
                    aria-label={t('moveUp', { name })}
                    onClick={() => move(type, index)}
                  >
                    <ArrowUp aria-hidden className="size-5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={saving || index === types.length - 1}
                    aria-label={t('moveDown', { name })}
                    onClick={() => move(type, index + 2)}
                  >
                    <ArrowDown aria-hidden className="size-5" />
                  </Button>
                  <Button variant="secondary" onClick={() => setEditing(type)}>
                    {tc('edit')}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={saving}
                    onClick={() =>
                      run(
                        wasteTypesService.setStatus(type.id, type.status === 'active' ? 'retired' : 'active'),
                        load,
                      )
                    }
                  >
                    {type.status === 'active' ? t('retire') : t('reactivate')}
                  </Button>
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {editing ? (
        <TypeDialog
          type={editing === 'new' ? null : editing}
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

function TypeDialog({
  type,
  onClose,
  onSaved,
}: {
  type: WasteTypeDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('environment.settings');
  const tw = useTranslations('environment.waste');
  const tc = useTranslations('common');
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const [en, setEn] = useState(type?.nameEn ?? '');
  const [ar, setAr] = useState(type?.nameAr ?? '');
  const [hazardous, setHazardous] = useState(type?.hazardous ?? false);
  const [unit, setUnit] = useState<WasteUnit>(type?.unit ?? 'kg');
  return (
    <FormDialog
      open
      title={type ? t('edit') : t('new')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        const names = [en.trim(), ar.trim()].filter(Boolean);
        if (names.length === 0 || names.some((n) => n.length < WASTE_LIMITS.typeNameMin)) {
          setError(t('missing'));
          return;
        }
        const body = { nameEn: en, nameAr: ar, hazardous, unit };
        run(type ? wasteTypesService.update(type.id, body) : wasteTypesService.create(body), onSaved);
      }}
    >
      <FormField id={`${ids}-en`} label={t('nameEn')}>
        <Input
          id={`${ids}-en`}
          dir="ltr"
          value={en}
          maxLength={WASTE_LIMITS.typeNameMax}
          onChange={(e) => setEn(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-ar`} label={t('nameAr')}>
        <Input
          id={`${ids}-ar`}
          dir="rtl"
          value={ar}
          maxLength={WASTE_LIMITS.typeNameMax}
          onChange={(e) => setAr(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-unit`} label={t('unit')}>
        <Select id={`${ids}-unit`} value={unit} onChange={(e) => setUnit(e.target.value as WasteUnit)}>
          {WASTE_UNITS.map((u) => (
            <option key={u} value={u}>
              {tw(`units.${u}`)}
            </option>
          ))}
        </Select>
      </FormField>
      <div className="flex flex-col gap-1">
        <Checkbox
          id={`${ids}-hazardous`}
          label={tw('hazardous')}
          checked={hazardous}
          disabled={type?.inUse}
          onChange={(e) => setHazardous(e.target.checked)}
        />
        <p className="text-sm text-muted-foreground">
          {type?.inUse ? t('hazardousInUse') : t('hazardousHint')}
        </p>
      </div>
    </FormDialog>
  );
}
