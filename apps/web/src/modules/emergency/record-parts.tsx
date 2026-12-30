'use client';

import {
  EMERGENCY_FILE_RULES,
  EMERGENCY_LIMITS,
  type EmergencyFileDto,
  type ImprovementDto,
} from '@hse/shared';
import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { RaiseActionDialog } from '@/modules/actions/raise-action-dialog';
import { RecordFiles } from '@/modules/app/record-files';
import { useSave } from '@/modules/app/use-save';
import { FileButton } from '@/modules/equipment/equipment-ui';
import { SmallChip } from '@/modules/inspections/inspection-ui';
import { FormDialog } from '@/modules/workforce/workforce-ui';

import { partId } from './emergency-ui';
import type { RecordService } from './emergency.service';
import { ReasonDialog } from './reason-dialog';

interface Common<T> {
  projectId: string;
  recordId: string;
  service: RecordService<T>;
  canEdit: boolean;
  onChange: (record: T) => void;
}

/** Doc 28 "Assign Improvements": each needs an action or a reason for none. */
export function Improvements<T>({
  projectId,
  recordId,
  service,
  canEdit,
  canRaise,
  items,
  onChange,
}: Common<T> & { canRaise: boolean; items: readonly ImprovementDto[] }) {
  const t = useTranslations('emergency.improvements');
  const ts = useTranslations('actions.status');
  const tc = useTranslations('common');
  const id = useId();
  const { error, saving, setError, run } = useSave();
  const [dialog, setDialog] = useState<{
    kind: 'text' | 'action' | 'reason';
    item: ImprovementDto | null;
  } | null>(null);
  const [text, setText] = useState('');
  const close = () => {
    setDialog(null);
    setError(null);
  };
  const done = (next: T) => {
    setDialog(null);
    onChange(next);
  };
  const openText = (item: ImprovementDto | null) => {
    setText(item?.text ?? '');
    setDialog({ kind: 'text', item });
  };
  return (
    <Card id={partId('improvements')} className="flex scroll-mt-32 flex-col gap-3 p-4">
      <h3 className="text-lg font-semibold">{t('title')}</h3>
      {error && dialog === null ? <Alert tone="danger">{error}</Alert> : null}
      {items.length === 0 ? <p className="text-sm text-muted-foreground">{t('none')}</p> : null}
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li
            key={item.id}
            id={partId('improvement_answer', item.id)}
            className="flex scroll-mt-32 flex-col gap-2 rounded-lg border border-border p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">{t('number', { seq: item.seq })}</span>
              {item.answered ? (
                <SmallChip icon={CheckCircle2}>{t('answered')}</SmallChip>
              ) : (
                <SmallChip icon={AlertTriangle} tone="warning">
                  {t('unanswered')}
                </SmallChip>
              )}
            </div>
            <p className="whitespace-pre-line">
              <bdi>{item.text}</bdi>
            </p>
            {item.noActionReason ? (
              <p className="text-sm text-muted-foreground">
                {t('noActionBecause')} <bdi>{item.noActionReason}</bdi>
              </p>
            ) : null}
            {item.actions.map((action) => (
              <p key={action.id} className="text-sm">
                <Link href={action.href} className="text-primary hover:underline">
                  <bdi dir="ltr" className="font-mono">
                    {action.reference}
                  </bdi>
                </Link>{' '}
                · {action.voided ? ts('voided') : ts(action.status as 'open')}
              </p>
            ))}
            {canEdit || canRaise ? (
              <div className="flex flex-wrap gap-2">
                {canRaise ? (
                  <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'action', item })}>
                    {t('raise')}
                  </Button>
                ) : null}
                {canEdit && !item.answered ? (
                  <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'reason', item })}>
                    {t('noAction')}
                  </Button>
                ) : null}
                {canEdit ? (
                  <Button variant="ghost" size="sm" onClick={() => openText(item)}>
                    {tc('edit')}
                  </Button>
                ) : null}
                {canEdit && item.actions.length === 0 ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => run(service.removeImprovement(projectId, recordId, item.id), onChange)}
                  >
                    {tc('remove')}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {canEdit && items.length < EMERGENCY_LIMITS.improvementsMax ? (
        <Button variant="secondary" className="self-start" onClick={() => openText(null)}>
          <Plus aria-hidden className="size-5" />
          {t('add')}
        </Button>
      ) : null}
      {dialog?.kind === 'text' ? (
        <FormDialog
          open
          title={dialog.item ? t('edit') : t('add')}
          error={error}
          saving={saving}
          submitLabel={tc('save')}
          cancelLabel={tc('cancel')}
          onClose={close}
          onSubmit={() => {
            if (text.trim().length < EMERGENCY_LIMITS.improvementMin) {
              setError(t('textShort'));
              return;
            }
            run(
              dialog.item
                ? service.updateImprovement(projectId, recordId, dialog.item.id, { text: text.trim() })
                : service.addImprovement(projectId, recordId, text.trim()),
              done,
            );
          }}
        >
          <FormField id={id} label={t('what')} required>
            <Textarea
              id={id}
              rows={4}
              value={text}
              maxLength={EMERGENCY_LIMITS.improvementMax}
              onChange={(e) => setText(e.target.value)}
            />
          </FormField>
        </FormDialog>
      ) : null}
      {dialog?.kind === 'action' && dialog.item ? (
        <RaiseActionDialog
          projectId={projectId}
          suggestion={dialog.item.text}
          send={(body) => service.raiseAction(projectId, recordId, dialog.item?.id ?? '', body)}
          onClose={close}
          onRaised={done}
        />
      ) : null}
      {dialog?.kind === 'reason' && dialog.item ? (
        <ReasonDialog
          title={t('noAction')}
          label={t('reason')}
          min={EMERGENCY_LIMITS.reasonMin}
          max={EMERGENCY_LIMITS.reasonMax}
          error={error}
          saving={saving}
          onClose={close}
          onSubmit={(noActionReason) =>
            run(
              service.updateImprovement(projectId, recordId, dialog.item?.id ?? '', { noActionReason }),
              done,
            )
          }
        />
      ) : null}
    </Card>
  );
}

export function RecordFilesCard<T>({
  projectId,
  recordId,
  service,
  canEdit,
  files,
  onChange,
}: Common<T> & { files: readonly EmergencyFileDto[] }) {
  const t = useTranslations('emergency.files');
  const { error, saving, run } = useSave();
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h3 className="text-lg font-semibold">{t('title')}</h3>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <RecordFiles
        files={files}
        load={(id) => service.file(projectId, recordId, id)}
        onRemove={
          canEdit ? (id) => run(service.removeFile(projectId, recordId, id), onChange) : undefined
        }
        empty={t('none')}
      />
      {canEdit && files.length < EMERGENCY_LIMITS.recordFilesMax ? (
        <FileButton
          label={saving ? t('adding') : t('add')}
          accept={EMERGENCY_FILE_RULES.contentTypes.join(',')}
          disabled={saving}
          onFile={(file) => run(service.addFile(projectId, recordId, file), onChange)}
        />
      ) : null}
    </Card>
  );
}
