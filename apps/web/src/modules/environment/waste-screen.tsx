'use client';

import {
  WASTE_FILE_KINDS,
  WASTE_FILE_RULES,
  WASTE_LIMITS,
  type WasteFileKind,
  type WasteRecordDto,
} from '@hse/shared';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useEffect, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { RaiseActionDialog } from '@/modules/actions/raise-action-dialog';
import { RecordFiles } from '@/modules/app/record-files';
import { useSave } from '@/modules/app/use-save';
import { useReadOnly } from '@/modules/billing/use-subscription-state';
import { FileButton } from '@/modules/equipment/equipment-ui';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { useLocalized } from '@/modules/inspections/inspection-ui';
import { useCurrentProject } from '@/modules/projects/project-context';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { wasteService } from './environment.service';
import { WasteFormDialog } from './waste-form';
import { useQuantity, WasteChips } from './waste-ui';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** US-103: one waste record with its files, its actions and what may still change. */
export function WasteRecordScreen() {
  const t = useTranslations('environment.waste');
  const tf = useTranslations('environment.waste.form');
  const ts = useTranslations('actions.status');
  const errorMessage = useErrorMessage();
  const readOnly = useReadOnly();
  const pick = useLocalized();
  const quantity = useQuantity();
  const { calendarDate, dateTime } = useDateFormat();
  const { project } = useCurrentProject();
  const { recordId } = useParams<{ recordId: string }>();
  const fileFailed = useSearchParams().get('file') === 'failed';
  const kindId = useId();
  const [record, setRecord] = useState<WasteRecordDto | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'edit' | 'void' | 'action' | null>(null);
  const [kind, setKind] = useState<WasteFileKind | null>(null);
  const { error, saving, run } = useSave();
  const load = useCallback(() => {
    wasteService.get(project.id, recordId).then(setRecord, (failure: unknown) => {
      setFailed(errorMessage(failure));
    });
  }, [project.id, recordId, errorMessage]);
  useEffect(load, [load]);

  if (!record) return failed ? <Alert tone="danger">{failed}</Alert> : <Spinner />;
  const can = readOnly
    ? { edit: false, addFiles: false, void: false, raiseActions: false }
    : record.can;
  const saved = (next: WasteRecordDto) => {
    setRecord(next);
    setDialog(null);
  };
  const fileKind = kind ?? (record.proofMissing ? 'disposal_proof' : 'transport_document');
  const typeName = pick({ en: record.typeNameEn, ar: record.typeNameAr });

  return (
    <div className="flex flex-col gap-4">
      <Link
        href={`/projects/${project.id}/environment/waste`}
        className="text-sm text-primary hover:underline"
      >
        {t('backToList')}
      </Link>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <bdi dir="ltr" className="font-mono text-muted-foreground">
            {record.reference}
          </bdi>
          <WasteChips item={record} />
        </div>
        <h2 className="text-xl font-semibold">
          {typeName} · <bdi>{quantity(record.quantity, record.unit)}</bdi>
        </h2>
      </div>
      {record.voided ? (
        <Alert tone="warning">
          {t('voidedBy', {
            name: record.voidedBy?.name ?? '',
            date: dateTime(record.voidedAt),
            reason: record.voidReason ?? '',
          })}
        </Alert>
      ) : null}
      {fileFailed && record.files.length === 0 ? <Alert tone="warning">{t('fileFailed')}</Alert> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {can.edit || can.raiseActions || can.void ? (
        <div className="flex flex-wrap gap-2">
          {can.edit ? (
            <Button variant="secondary" onClick={() => setDialog('edit')}>
              {tf('edit')}
            </Button>
          ) : null}
          {can.raiseActions ? (
            <Button variant="secondary" onClick={() => setDialog('action')}>
              {t('raiseAction')}
            </Button>
          ) : null}
          {can.void ? (
            <Button variant="ghost" onClick={() => setDialog('void')}>
              {t('void')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {!can.edit && can.addFiles ? (
        <p className="text-sm text-muted-foreground">{t('locked', { days: WASTE_LIMITS.editDays })}</p>
      ) : null}

      <Card className="p-4">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Detail label={tf('collectedOn')}>{calendarDate(record.collectedOn)}</Detail>
          <Detail label={tf('treatment')}>{t(`treatments.${record.treatment}`)}</Detail>
          {record.collector ? (
            <Detail label={tf('collector')}>
              <bdi>{record.collector}</bdi>
            </Detail>
          ) : null}
          {record.destination ? (
            <Detail label={tf('destination')}>
              <bdi>{record.destination}</bdi>
            </Detail>
          ) : null}
          {record.documentNumber ? (
            <Detail label={tf('documentNumber')}>
              <bdi dir="ltr">{record.documentNumber}</bdi>
            </Detail>
          ) : null}
          {record.vehiclePlate ? (
            <Detail label={tf('plate')}>
              <bdi dir="ltr">{record.vehiclePlate}</bdi>
            </Detail>
          ) : null}
          {record.placeName ? (
            <Detail label={tf('place')}>
              <bdi>{record.placeName}</bdi>
            </Detail>
          ) : null}
          <Detail label={t('recorded')}>
            {record.createdBy ? <bdi>{record.createdBy.name}</bdi> : null} · {dateTime(record.createdAt)}
          </Detail>
          {record.note ? (
            <div className="sm:col-span-2">
              <Detail label={tf('note')}>
                <span className="whitespace-pre-line">{record.note}</span>
              </Detail>
            </div>
          ) : null}
        </dl>
      </Card>

      <Card className="flex flex-col gap-3 p-4">
        <h3 className="font-semibold">{t('files')}</h3>
        <RecordFiles
          files={record.files.map((f) => ({
            id: f.id,
            name: f.name,
            contentType: f.contentType,
            label: t(`fileKinds.${f.kind}`),
            removable: f.canRemove && !readOnly,
          }))}
          load={(id) => wasteService.file(project.id, record.id, id)}
          onRemove={(id) => run(wasteService.removeFile(project.id, record.id, id), saved)}
          empty={t('noFiles')}
        />
        {can.addFiles && record.files.length < WASTE_LIMITS.filesMax ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <FormField id={kindId} label={t('fileKind')}>
              <Select
                id={kindId}
                value={fileKind}
                onChange={(e) => setKind(e.target.value as WasteFileKind)}
              >
                {WASTE_FILE_KINDS.map((x) => (
                  <option key={x} value={x}>
                    {t(`fileKinds.${x}`)}
                  </option>
                ))}
              </Select>
            </FormField>
            <FileButton
              label={saving ? t('adding') : t('addFile')}
              accept={WASTE_FILE_RULES.contentTypes.join(',')}
              disabled={saving}
              onFile={(file) =>
                run(wasteService.addFile(project.id, record.id, file, fileKind), (next) => {
                  setKind(null);
                  saved(next);
                })
              }
            />
          </div>
        ) : null}
      </Card>

      {record.actions.length > 0 ? (
        <Card className="flex flex-col gap-3 p-4">
          <h3 className="font-semibold">{t('actions')}</h3>
          <ul className="flex flex-col gap-2">
            {record.actions.map((a) => (
              <li key={a.id}>
                <Link href={a.href} className="text-primary hover:underline">
                  <bdi dir="ltr" className="font-mono">
                    {a.reference}
                  </bdi>{' '}
                  · <bdi>{a.title}</bdi>
                </Link>
                <span className="ms-2 text-sm text-muted-foreground">{ts(a.status as 'open')}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {dialog === 'edit' ? (
        <WasteFormDialog
          projectId={project.id}
          record={record}
          onClose={() => setDialog(null)}
          onSaved={(next) => saved(next)}
        />
      ) : null}
      {dialog === 'action' ? (
        <RaiseActionDialog
          projectId={project.id}
          send={(body) => wasteService.raiseAction(project.id, record.id, body)}
          onClose={() => setDialog(null)}
          onRaised={saved}
        />
      ) : null}
      {dialog === 'void' ? (
        <VoidDialog
          record={record}
          projectId={project.id}
          onClose={() => setDialog(null)}
          onSaved={saved}
        />
      ) : null}
    </div>
  );
}

function VoidDialog({
  record,
  projectId,
  onClose,
  onSaved,
}: {
  record: WasteRecordDto;
  projectId: string;
  onClose: () => void;
  onSaved: (record: WasteRecordDto) => void;
}) {
  const t = useTranslations('environment.waste');
  const tc = useTranslations('common');
  const id = useId();
  const { error, saving, setError, run } = useSave();
  const [reason, setReason] = useState('');
  return (
    <FormDialog
      open
      tone="danger"
      title={t('voidTitle', { ref: record.reference })}
      error={error}
      saving={saving}
      submitLabel={t('void')}
      cancelLabel={tc('cancel')}
      onClose={onClose}
      onSubmit={() => {
        if (reason.trim().length < WASTE_LIMITS.reasonMin) {
          setError(t('reasonMissing'));
          return;
        }
        run(wasteService.void(projectId, record.id, record.version, reason.trim()), onSaved);
      }}
    >
      <p>{t('voidMeaning')}</p>
      <FormField id={id} label={t('reason')} required>
        <Textarea
          id={id}
          rows={3}
          value={reason}
          maxLength={WASTE_LIMITS.reasonMax}
          onChange={(e) => setReason(e.target.value)}
        />
      </FormField>
    </FormDialog>
  );
}
