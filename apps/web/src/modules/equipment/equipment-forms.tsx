'use client';

import {
  addIsoDays,
  EQUIPMENT_LIMITS,
  EQUIPMENT_OWNERSHIPS,
  type EquipmentDefaultSchedule,
  equipmentDefaultNotice,
  type EquipmentDto,
  equipmentIntervalDays,
  type EquipmentOptionsDto,
  type EquipmentOwnership,
  type EquipmentSummaryDto,
  type EquipmentTemplateOptionDto,
  type PlaceSelection,
} from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { PlacePicker } from '@/modules/projects/place-picker';
import { FormDialog, todayIso } from '@/modules/workforce/workforce-ui';
import { cn } from '@/utils/cn';

import { equipmentService } from './equipment.service';
import { AvailabilityBadge, EquipmentCode, useIntervalText } from './equipment-ui';

export const NO_PLACE: PlaceSelection = { areaId: null, locationId: null, workZoneId: null };

export interface IntervalValue {
  unit: 'day' | 'month';
  count: number;
  noticeDays: number;
}

const COMMON: readonly { key: string; unit: 'day' | 'month'; count: number }[] = [
  { key: 'daily', unit: 'day', count: 1 },
  { key: 'weekly', unit: 'day', count: 7 },
  { key: 'monthly', unit: 'month', count: 1 },
  { key: 'quarterly', unit: 'month', count: 3 },
  { key: 'halfYearly', unit: 'month', count: 6 },
  { key: 'yearly', unit: 'month', count: 12 },
];

/** US-097: a number and a unit, with the common choices as chips. */
export function IntervalFields({
  value,
  onChange,
}: {
  value: IntervalValue;
  onChange: (value: IntervalValue) => void;
}) {
  const t = useTranslations('equipment.schedules');
  const ids = useId();
  const set = (unit: 'day' | 'month', count: number) =>
    onChange({ unit, count, noticeDays: equipmentDefaultNotice(unit, count) });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('interval')}>
        {COMMON.map((c) => {
          const on = value.unit === c.unit && value.count === c.count;
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={on}
              onClick={() => set(c.unit, c.count)}
              className={cn(
                'min-h-10 rounded-full border px-3 text-sm',
                on ? 'border-primary bg-primary text-white' : 'border-border hover:bg-muted',
              )}
            >
              {t(`common.${c.key}` as 'common.daily')}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <FormField id={`${ids}-count`} label={t('every')}>
          <Input
            id={`${ids}-count`}
            type="number"
            dir="ltr"
            min={1}
            max={
              value.unit === 'day'
                ? EQUIPMENT_LIMITS.intervalDaysMax
                : EQUIPMENT_LIMITS.intervalMonthsMax
            }
            value={value.count || ''}
            onChange={(e) => set(value.unit, Number(e.target.value))}
          />
        </FormField>
        <FormField id={`${ids}-unit`} label={t('unit')}>
          <Select
            id={`${ids}-unit`}
            value={value.unit}
            onChange={(e) => set(e.target.value as 'day' | 'month', value.count)}
          >
            <option value="day">{t('days')}</option>
            <option value="month">{t('months')}</option>
          </Select>
        </FormField>
        <FormField id={`${ids}-notice`} label={t('notice')}>
          <Input
            id={`${ids}-notice`}
            type="number"
            dir="ltr"
            min={0}
            max={EQUIPMENT_LIMITS.noticeDaysMax}
            value={value.noticeDays}
            onChange={(e) => onChange({ ...value, noticeDays: Number(e.target.value) })}
          />
        </FormField>
      </div>
    </div>
  );
}

export function intervalValid(value: IntervalValue): boolean {
  return (
    value.count >= 1 &&
    value.count <=
      (value.unit === 'day'
        ? EQUIPMENT_LIMITS.intervalDaysMax
        : EQUIPMENT_LIMITS.intervalMonthsMax) &&
    value.noticeDays >= 0 &&
    value.noticeDays <= EQUIPMENT_LIMITS.noticeDaysMax &&
    value.noticeDays < equipmentIntervalDays(value.unit, value.count)
  );
}

export interface DetailsValue {
  code: string;
  name: string;
  categoryId: string;
  manufacturer: string;
  model: string;
  serial: string;
  year: string;
  capacity: string;
  ownership: EquipmentOwnership;
  ownerName: string;
  description: string;
}

const EMPTY: DetailsValue = {
  code: '',
  name: '',
  categoryId: '',
  manufacturer: '',
  model: '',
  serial: '',
  year: '',
  capacity: '',
  ownership: 'owned',
  ownerName: '',
  description: '',
};

export const detailsOf = (item: EquipmentDto): DetailsValue => ({
  code: item.code,
  name: item.name,
  categoryId: item.category.id,
  manufacturer: item.manufacturer ?? '',
  model: item.model ?? '',
  serial: item.serial ?? '',
  year: item.year ? String(item.year) : '',
  capacity: item.capacity ?? '',
  ownership: item.ownership,
  ownerName: item.ownerName ?? '',
  description: item.description ?? '',
});

const bodyOf = (v: DetailsValue) => ({
  ...v,
  code: v.code.trim(),
  name: v.name.trim(),
  year: Number(v.year) || null,
});

function detailsProblem(v: DetailsValue): 'missing' | 'code' | 'owner' | null {
  if (!v.code.trim() || v.name.trim().length < EQUIPMENT_LIMITS.nameMin || !v.categoryId)
    return 'missing';
  if (!/^[\p{L}\p{N}\-/._]+$/u.test(v.code.trim())) return 'code';
  if (v.ownership !== 'owned' && v.ownerName.trim().length < EQUIPMENT_LIMITS.ownerMin)
    return 'owner';
  return null;
}

function DetailsFields({
  value,
  onChange,
  options,
}: {
  value: DetailsValue;
  onChange: (v: DetailsValue) => void;
  options: EquipmentOptionsDto;
}) {
  const t = useTranslations('equipment.form');
  const pick = useLocalized();
  const ids = useId();
  const set = <K extends keyof DetailsValue>(key: K, next: DetailsValue[K]) =>
    onChange({ ...value, [key]: next });
  const text = (
    key: 'manufacturer' | 'model' | 'serial' | 'capacity',
    max: number,
    ltr = false,
  ) => (
    <FormField id={`${ids}-${key}`} label={t(key)}>
      <Input
        id={`${ids}-${key}`}
        {...(ltr ? { dir: 'ltr' } : {})}
        autoCorrect="off"
        value={value[key]}
        maxLength={max}
        onChange={(e) => set(key, e.target.value)}
      />
    </FormField>
  );
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-code`} label={t('code')} hint={t('codeHint')} required>
          <Input
            id={`${ids}-code`}
            dir="ltr"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={value.code}
            maxLength={EQUIPMENT_LIMITS.codeMax}
            onChange={(e) => set('code', e.target.value)}
          />
        </FormField>
        <FormField id={`${ids}-name`} label={t('name')} required>
          <Input
            id={`${ids}-name`}
            value={value.name}
            maxLength={EQUIPMENT_LIMITS.nameMax}
            onChange={(e) => set('name', e.target.value)}
          />
        </FormField>
      </div>
      <FormField id={`${ids}-category`} label={t('category')} required>
        <Select
          id={`${ids}-category`}
          value={value.categoryId}
          onChange={(e) => set('categoryId', e.target.value)}
        >
          <option value="">{t('chooseCategory')}</option>
          {options.categories
            .filter((c) => c.status === 'active' || c.id === value.categoryId)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {pick({ en: c.nameEn, ar: c.nameAr })}
              </option>
            ))}
        </Select>
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${ids}-ownership`} label={t('ownership')}>
          <Select
            id={`${ids}-ownership`}
            value={value.ownership}
            onChange={(e) => set('ownership', e.target.value as EquipmentOwnership)}
          >
            {EQUIPMENT_OWNERSHIPS.map((o) => (
              <option key={o} value={o}>
                {t(`ownerships.${o}`)}
              </option>
            ))}
          </Select>
        </FormField>
        {value.ownership !== 'owned' ? (
          <FormField id={`${ids}-owner`} label={t('ownerName')} required>
            <Input
              id={`${ids}-owner`}
              value={value.ownerName}
              maxLength={EQUIPMENT_LIMITS.ownerMax}
              onChange={(e) => set('ownerName', e.target.value)}
            />
          </FormField>
        ) : null}
      </div>
      <details className="flex flex-col gap-3">
        <summary className="min-h-10 cursor-pointer font-medium">{t('more')}</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {text('manufacturer', EQUIPMENT_LIMITS.detailMax)}
          {text('model', EQUIPMENT_LIMITS.detailMax)}
          {text('serial', EQUIPMENT_LIMITS.detailMax, true)}
          {text('capacity', EQUIPMENT_LIMITS.capacityMax)}
          <FormField id={`${ids}-year`} label={t('year')}>
            <Input
              id={`${ids}-year`}
              type="number"
              dir="ltr"
              min={EQUIPMENT_LIMITS.yearMin}
              value={value.year}
              onChange={(e) => set('year', e.target.value)}
            />
          </FormField>
        </div>
        <FormField id={`${ids}-description`} label={t('description')}>
          <Textarea
            id={`${ids}-description`}
            value={value.description}
            maxLength={EQUIPMENT_LIMITS.descriptionMax}
            onChange={(e) => set('description', e.target.value)}
          />
        </FormField>
      </details>
    </>
  );
}

function DateField({
  label,
  value,
  onChange,
  today,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  today: string;
}) {
  const id = useId();
  return (
    <FormField id={id} label={label} required>
      <Input
        id={id}
        type="date"
        dir="ltr"
        min={addIsoDays(today, -EQUIPMENT_LIMITS.backDateDays)}
        max={today}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </FormField>
  );
}

/** US-095: New, or an existing item by its exact asset code. */
export function AddEquipmentDialog({
  projectId,
  emergency = false,
  onClose,
  onAdded,
}: {
  projectId: string;
  /** US-108: emergency categories first, and a warning when no place is chosen. */
  emergency?: boolean;
  onClose: () => void;
  onAdded: (item: EquipmentDto) => void;
}) {
  const t = useTranslations('equipment.add');
  const tf = useTranslations('equipment.form');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const interval = useIntervalText();
  const pick = useLocalized();
  const codeId = useId();
  const [today] = useState(todayIso);
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [options, setOptions] = useState<EquipmentOptionsDto | null>(null);
  const [value, setValue] = useState<DetailsValue>(EMPTY);
  const [fromOn, setFromOn] = useState(today);
  const [place, setPlace] = useState<PlaceSelection>(NO_PLACE);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [placeWarned, setPlaceWarned] = useState(false);
  const [found, setFound] = useState<EquipmentSummaryDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    equipmentService
      .options(projectId)
      .then(
        (loaded) =>
          setOptions(
            emergency
              ? {
                  ...loaded,
                  categories: [...loaded.categories].sort(
                    (a, b) => Number(b.emergency) - Number(a.emergency),
                  ),
                }
              : loaded,
          ),
        (failure: unknown) => setError(errorMessage(failure)),
      );
  }, [projectId, emergency, errorMessage]);

  const category = options?.categories.find((c) => c.id === value.categoryId);
  const proposed: { schedule: EquipmentDefaultSchedule; template: EquipmentTemplateOptionDto }[] = (
    category?.defaultSchedules ?? []
  ).flatMap((schedule) => {
    const template = options?.templates.find((x) => x.id === schedule.templateId);
    return template ? [{ schedule, template }] : [];
  });

  const submit = () => {
    if (mode === 'existing' && !found) {
      if (!code.trim()) {
        setError(t('codeMissing'));
        return;
      }
      setError(null);
      setSaving(true);
      equipmentService
        .lookup(projectId, code.trim())
        .then(setFound, (failure: unknown) => setError(errorMessage(failure)))
        .finally(() => setSaving(false));
      return;
    }
    const problem = mode === 'new' ? detailsProblem(value) : null;
    if (problem) {
      setError(tf(`problems.${problem}`));
      return;
    }
    if (emergency && !place.areaId && !placeWarned) {
      setPlaceWarned(true);
      return;
    }
    setSaving(true);
    setError(null);
    (mode === 'new'
      ? equipmentService.register(projectId, {
          ...bodyOf(value),
          fromOn,
          place,
          schedules: proposed
            .filter((p) => !skipped.includes(p.template.id))
            .map((p) => ({ ...p.schedule, firstDueOn: today })),
        })
      : equipmentService.assign(projectId, { code: found?.code ?? code, fromOn, place })
    )
      .then(onAdded, (failure: unknown) => setError(errorMessage(failure)))
      .finally(() => setSaving(false));
  };

  return (
    <FormDialog
      open
      title={t('title')}
      error={error}
      saving={saving}
      submitLabel={mode === 'new' ? t('save') : found ? t('assign') : t('find')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={submit}
    >
      <div
        className="grid grid-cols-2 rounded-lg border border-border"
        role="group"
        aria-label={t('title')}
      >
        {(['new', 'existing'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m);
              setError(null);
            }}
            className={cn(
              'min-h-12 font-medium first:rounded-s-lg last:rounded-e-lg',
              mode === m ? 'bg-primary text-white' : 'hover:bg-muted',
            )}
          >
            {t(m)}
          </button>
        ))}
      </div>
      {mode === 'new' ? (
        !options ? (
          <Spinner />
        ) : (
          <>
            <DetailsFields value={value} onChange={setValue} options={options} />
            {proposed.length > 0 ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-medium">{t('schedules')}</legend>
                {proposed.map(({ schedule, template }) => (
                  <Checkbox
                    key={template.id}
                    id={`schedule-${template.id}`}
                    label={`${pick({ en: template.nameEn, ar: template.nameAr })} · ${interval(schedule.unit, schedule.count)}`}
                    checked={!skipped.includes(template.id)}
                    onChange={(e) =>
                      setSkipped((s) =>
                        e.target.checked
                          ? s.filter((id) => id !== template.id)
                          : [...s, template.id],
                      )
                    }
                  />
                ))}
              </fieldset>
            ) : null}
          </>
        )
      ) : (
        <>
          <FormField id={codeId} label={tf('code')} hint={t('existingHint')} required>
            <Input
              id={codeId}
              dir="ltr"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={code}
              maxLength={EQUIPMENT_LIMITS.codeMax}
              onChange={(e) => {
                setCode(e.target.value);
                setFound(null);
              }}
            />
          </FormField>
          {found ? (
            <div className="flex flex-col gap-1 rounded-xl border border-border p-4">
              <EquipmentCode>{found.code}</EquipmentCode>
              <bdi>{found.name}</bdi>
              <AvailabilityBadge value={found.availability} />
            </div>
          ) : null}
        </>
      )}
      {mode === 'new' || found ? (
        <>
          <DateField label={t('fromOn')} value={fromOn} onChange={setFromOn} today={today} />
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">{t('place')}</span>
            <PlacePicker projectId={projectId} value={place} onChange={setPlace} />
          </div>
          {placeWarned && !place.areaId ? <Alert tone="warning">{t('placeWarning')}</Alert> : null}
        </>
      ) : null}
    </FormDialog>
  );
}

export function EditEquipmentDialog({
  projectId,
  item,
  onClose,
  onSaved,
}: {
  projectId: string | null;
  item: EquipmentDto;
  onClose: () => void;
  onSaved: (item: EquipmentDto) => void;
}) {
  const t = useTranslations('equipment.form');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const [options, setOptions] = useState<EquipmentOptionsDto | null>(null);
  const [value, setValue] = useState(() => detailsOf(item));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    equipmentService
      .options(projectId)
      .then(setOptions, (failure: unknown) => setError(errorMessage(failure)));
  }, [projectId, errorMessage]);
  return (
    <FormDialog
      open
      title={t('edit')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        const problem = detailsProblem(value);
        if (problem) {
          setError(t(`problems.${problem}`));
          return;
        }
        setSaving(true);
        equipmentService
          .update(projectId, item.id, { ...bodyOf(value), version: item.version })
          .then(onSaved, (failure: unknown) => setError(errorMessage(failure)))
          .finally(() => setSaving(false));
      }}
    >
      {options ? (
        <DetailsFields value={value} onChange={setValue} options={options} />
      ) : (
        <Spinner />
      )}
    </FormDialog>
  );
}

/** Two taps from the tab, one text field, an optional photo (US-100). */
export function ReportUnsafeDialog({
  projectId,
  item,
  onClose,
  onReported,
}: {
  projectId: string;
  item: { id: string; code: string; name: string };
  onClose: () => void;
  onReported: () => void;
}) {
  const t = useTranslations('equipment.report');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const id = useId();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [holdId, setHoldId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const hold =
      holdId ?? (await equipmentService.reportUnsafe(projectId, item.id, text.trim())).id;
    // The report counts even when its photo fails: a second try sends only the photo.
    setHoldId(hold);
    if (photo) await equipmentService.holdFile(projectId, item.id, hold, photo);
  };
  return (
    <FormDialog
      open
      tone="danger"
      title={t('title', { code: item.code })}
      error={error}
      saving={saving}
      submitLabel={t('submit')}
      cancelLabel={tc('cancel')}
      onClose={() => {
        if (holdId) onReported();
        else onClose();
      }}
      onSubmit={() => {
        if (text.trim().length < EQUIPMENT_LIMITS.reportMin) {
          setError(t('missing'));
          return;
        }
        setSaving(true);
        save()
          .then(onReported, (failure: unknown) => setError(errorMessage(failure)))
          .finally(() => setSaving(false));
      }}
    >
      <p>{t('meaning')}</p>
      <FormField id={id} label={t('what')} required>
        <Textarea
          id={id}
          value={text}
          disabled={holdId !== null}
          maxLength={EQUIPMENT_LIMITS.reportMax}
          onChange={(e) => setText(e.target.value)}
        />
      </FormField>
      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex min-h-12 cursor-pointer items-center rounded-lg border border-border px-4 font-medium hover:bg-muted">
          {t('photo')}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
          />
        </label>
        {photo ? (
          <span className="inline-flex items-center gap-2 text-sm">
            <bdi>{photo.name}</bdi>
            <Button variant="ghost" size="sm" onClick={() => setPhoto(null)}>
              {tc('remove')}
            </Button>
          </span>
        ) : null}
      </div>
    </FormDialog>
  );
}
