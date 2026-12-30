'use client';

import {
  addIsoDays,
  missingHazardousFields,
  type PlaceSelection,
  WASTE_FILE_RULES,
  WASTE_LIMITS,
  WASTE_TREATMENTS,
  WASTE_UNITS,
  wasteDateIssue,
  type WasteOptionsDto,
  type WasteRecordDto,
  type WasteTreatment,
  type WasteUnit,
  zonedIsoDate,
} from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useSave } from '@/modules/app/use-save';
import { FileButton } from '@/modules/equipment/equipment-ui';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { PlacePicker } from '@/modules/projects/place-picker';
import { useCompany } from '@/modules/tenant/tenant-provider';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { wasteService } from './environment.service';

/** US-103: one form for a new record and a change within the seven days. */
export function WasteFormDialog({
  projectId,
  record,
  onClose,
  onSaved,
}: {
  projectId: string;
  record: WasteRecordDto | null;
  onClose: () => void;
  /** `fileFailed`: the record is saved, its document isn't. */
  onSaved: (record: WasteRecordDto, fileFailed: boolean) => void;
}) {
  const t = useTranslations('environment.waste.form');
  const tw = useTranslations('environment.waste');
  const tc = useTranslations('common');
  const pick = useLocalized();
  const company = useCompany();
  const ids = useId();
  const { error, saving, setError, run } = useSave();
  const today = zonedIsoDate(Date.now(), company?.timeZone ?? 'Asia/Riyadh');
  const [options, setOptions] = useState<WasteOptionsDto | null>(null);
  const [collectedOn, setCollectedOn] = useState(record?.collectedOn ?? today);
  const [typeId, setTypeId] = useState(record?.typeId ?? '');
  const [quantity, setQuantity] = useState(record ? String(record.quantity) : '');
  const [unit, setUnit] = useState<WasteUnit>(record?.unit ?? 'm3');
  const [treatment, setTreatment] = useState<WasteTreatment | ''>(record?.treatment ?? '');
  const [collector, setCollector] = useState(record?.collector ?? '');
  const [plate, setPlate] = useState(record?.vehiclePlate ?? '');
  const [destination, setDestination] = useState(record?.destination ?? '');
  const [documentNumber, setDocumentNumber] = useState(record?.documentNumber ?? '');
  const [place, setPlace] = useState<PlaceSelection>(record?.place ?? {});
  const [note, setNote] = useState(record?.note ?? '');
  const [file, setFile] = useState<File | null>(null);
  useEffect(() => {
    wasteService.options(projectId).then(setOptions, () => setError(t('optionsFailed')));
  }, [projectId, setError, t]);

  const types = options?.types ?? [];
  const type = types.find((x) => x.id === typeId) ?? null;
  // A retired type stays on the records made with it.
  const keepsType = record !== null && typeId === record.typeId;
  const hazardous = keepsType ? record.hazardous : (type?.hazardous ?? false);
  const needed = (label: string) => (hazardous ? { label, required: true } : { label });

  const problem = (): string | null => {
    if (!typeId) return t('problems.type');
    const amount = Number(quantity);
    if (!(amount > 0) || amount > WASTE_LIMITS.quantityMax) return t('problems.quantity');
    const date = collectedOn ? wasteDateIssue(collectedOn, today) : 'tooOld';
    if (date && collectedOn !== record?.collectedOn)
      return t(`problems.${date}`, { days: WASTE_LIMITS.backDateDays });
    if (!treatment) return t('problems.treatment');
    if (hazardous && missingHazardousFields({ collector, destination, documentNumber }).length > 0)
      return t('problems.hazardous');
    return null;
  };

  const submit = () => {
    const found = problem();
    if (found || !treatment) {
      setError(found);
      return;
    }
    const body = {
      collectedOn,
      typeId,
      quantity: Number(quantity),
      unit,
      treatment,
      collector,
      vehiclePlate: plate,
      destination,
      documentNumber,
      place: place.areaId ? place : null,
      note,
    };
    if (record) {
      run(wasteService.update(projectId, record.id, { ...body, version: record.version }), (saved) =>
        onSaved(saved, false),
      );
      return;
    }
    run(
      wasteService.create(projectId, body).then(async (saved) => {
        if (!file) return { saved, failed: false };
        const withFile = await wasteService
          .addFile(projectId, saved.id, file, 'transport_document')
          .catch(() => null);
        return { saved: withFile ?? saved, failed: withFile === null };
      }),
      ({ saved, failed }) => onSaved(saved, failed),
    );
  };

  return (
    <FormDialog
      open
      title={record ? t('edit') : t('new')}
      error={error}
      saving={saving}
      submitLabel={tc('save')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={submit}
    >
      {!options ? <Spinner /> : null}
      <FormField id={`${ids}-date`} label={t('collectedOn')} required>
        <Input
          id={`${ids}-date`}
          type="date"
          dir="ltr"
          min={addIsoDays(today, -WASTE_LIMITS.backDateDays)}
          max={today}
          value={collectedOn}
          onChange={(e) => setCollectedOn(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-type`} label={t('type')} required>
        <Select
          id={`${ids}-type`}
          value={typeId}
          onChange={(e) => {
            setTypeId(e.target.value);
            const chosen = types.find((x) => x.id === e.target.value);
            if (chosen) setUnit(chosen.unit);
          }}
        >
          <option value="">{t('chooseType')}</option>
          {record && !types.some((x) => x.id === record.typeId) ? (
            <option value={record.typeId}>{pick({ en: record.typeNameEn, ar: record.typeNameAr })}</option>
          ) : null}
          {types.map((x) => (
            <option key={x.id} value={x.id}>
              {pick({ en: x.nameEn, ar: x.nameAr })}
              {x.hazardous ? ` · ${tw('hazardous')}` : ''}
            </option>
          ))}
        </Select>
      </FormField>
      {hazardous ? <Alert tone="warning">{t('hazardousHint')}</Alert> : null}
      <div className="grid grid-cols-2 gap-3">
        <FormField id={`${ids}-quantity`} label={t('quantity')} required>
          <Input
            id={`${ids}-quantity`}
            type="number"
            inputMode="decimal"
            dir="ltr"
            min={0}
            step="0.001"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </FormField>
        <FormField id={`${ids}-unit`} label={t('unit')} required>
          <Select id={`${ids}-unit`} value={unit} onChange={(e) => setUnit(e.target.value as WasteUnit)}>
            {WASTE_UNITS.map((u) => (
              <option key={u} value={u}>
                {tw(`units.${u}`)}
              </option>
            ))}
          </Select>
        </FormField>
      </div>
      <FormField id={`${ids}-treatment`} label={t('treatment')} required>
        <Select
          id={`${ids}-treatment`}
          value={treatment}
          onChange={(e) => setTreatment(e.target.value as WasteTreatment | '')}
        >
          <option value="">{t('chooseTreatment')}</option>
          {WASTE_TREATMENTS.map((x) => (
            <option key={x} value={x}>
              {tw(`treatments.${x}`)}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id={`${ids}-collector`} {...needed(t('collector'))}>
        <Input
          id={`${ids}-collector`}
          list={`${ids}-collectors`}
          value={collector}
          maxLength={WASTE_LIMITS.collectorMax}
          onChange={(e) => setCollector(e.target.value)}
        />
        <datalist id={`${ids}-collectors`}>
          {(options?.collectors ?? []).map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </FormField>
      <FormField id={`${ids}-destination`} {...needed(t('destination'))}>
        <Input
          id={`${ids}-destination`}
          list={`${ids}-destinations`}
          value={destination}
          maxLength={WASTE_LIMITS.destinationMax}
          onChange={(e) => setDestination(e.target.value)}
        />
        <datalist id={`${ids}-destinations`}>
          {(options?.destinations ?? []).map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </FormField>
      <FormField id={`${ids}-document`} {...needed(t('documentNumber'))}>
        <Input
          id={`${ids}-document`}
          dir="ltr"
          value={documentNumber}
          maxLength={WASTE_LIMITS.documentMax}
          onChange={(e) => setDocumentNumber(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-plate`} label={t('plate')}>
        <Input
          id={`${ids}-plate`}
          dir="ltr"
          value={plate}
          maxLength={WASTE_LIMITS.plateMax}
          onChange={(e) => setPlate(e.target.value)}
        />
      </FormField>
      <FormField id={`${ids}-place`} label={t('place')}>
        <PlacePicker
          id={`${ids}-place`}
          projectId={projectId}
          value={place}
          onChange={setPlace}
          {...(record?.placeName ? { inactiveLabel: record.placeName } : {})}
        />
      </FormField>
      <FormField id={`${ids}-note`} label={t('note')}>
        <Textarea
          id={`${ids}-note`}
          rows={3}
          value={note}
          maxLength={WASTE_LIMITS.noteMax}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
      {!record ? (
        <div className="flex flex-col gap-2">
          <FileButton
            label={file ? t('changeDocument') : t('addDocument')}
            accept={WASTE_FILE_RULES.contentTypes.join(',')}
            onFile={setFile}
          />
          {file ? <bdi className="text-sm text-muted-foreground">{file.name}</bdi> : null}
        </div>
      ) : null}
    </FormDialog>
  );
}
