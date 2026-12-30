'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Textarea } from '@/components/ui/textarea';
import { FormDialog } from '@/modules/workforce/workforce-ui';

/** One required reason, for a return, a cancellation or "no action needed". */
export function ReasonDialog({
  title,
  label,
  min,
  max,
  error,
  saving,
  tone,
  onClose,
  onSubmit,
}: {
  title: string;
  label: string;
  min: number;
  max: number;
  error: string | null;
  saving: boolean;
  tone?: 'primary' | 'danger';
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const t = useTranslations('emergency');
  const tc = useTranslations('common');
  const id = useId();
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      open
      title={title}
      error={problem ?? error}
      saving={saving}
      submitLabel={title}
      cancelLabel={tc('cancel')}
      {...(tone ? { tone } : {})}
      onClose={onClose}
      onSubmit={() => {
        if (reason.trim().length < min) {
          setProblem(t('reasonShort', { min }));
          return;
        }
        setProblem(null);
        onSubmit(reason.trim());
      }}
    >
      <FormField id={id} label={label} required>
        <Textarea id={id} rows={3} value={reason} maxLength={max} onChange={(e) => setReason(e.target.value)} />
      </FormField>
    </FormDialog>
  );
}
