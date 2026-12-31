'use client';

import {
  extendedTrialEnd,
  PLATFORM_LIMITS,
  type PlatformCompanyDetailDto,
} from '@hse/shared';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { type ReactNode, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useSave } from '@/modules/app/use-save';
import { PanelDialog } from '@/modules/filters/panel-dialog';

import { platformCompaniesService } from './platform-companies.service';

export interface CompanyDialogProps {
  company: PlatformCompanyDetailDto;
  onClose: () => void;
  onDone: (company: PlatformCompanyDetailDto) => void;
}

function Footer({
  label,
  tone,
  saving,
  onSave,
  onClose,
}: {
  label: string;
  tone?: 'danger';
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
}) {
  const tc = useTranslations('common');
  return (
    <>
      <Button variant="secondary" onClick={onClose}>
        {tc('cancel')}
      </Button>
      <Button variant={tone ?? 'primary'} disabled={saving} onClick={onSave}>
        {saving ? <Spinner /> : null}
        {label}
      </Button>
    </>
  );
}

function ReasonField({
  label,
  hint,
  max,
  required = true,
  value,
  error,
  onChange,
}: {
  label: string;
  hint?: ReactNode;
  max: number;
  required?: boolean;
  value: string;
  error?: string | undefined;
  onChange: (value: string) => void;
}) {
  const tc = useTranslations('common');
  const id = useId();
  return (
    <FormField
      id={id}
      label={label}
      required={required}
      requiredLabel={tc('required')}
      error={error ?? null}
      hint={hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
    >
      <Textarea
        id={id}
        dir="auto"
        className="min-h-24"
        maxLength={max}
        value={value}
        invalid={error !== undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
    </FormField>
  );
}

/** US-117: the consequence, a reason, and the company's address typed out. */
export function SuspendDialog({ company, onClose, onDone }: CompanyDialogProps) {
  const t = useTranslations('platformCompanies.suspend');
  const tc = useTranslations('common');
  const id = useId();
  const { run, saving, error } = useSave();
  const [reason, setReason] = useState('');
  const [sendReason, setSendReason] = useState(false);
  const [confirmSlug, setConfirmSlug] = useState('');
  const [errors, setErrors] = useState<{ reason?: string; slug?: string }>({});
  const address = `\u2066${company.slug}\u2069`;
  const save = () => {
    const found = {
      ...(reason.trim().length < PLATFORM_LIMITS.suspensionReasonMin
        ? { reason: t('reasonMissing') }
        : {}),
      ...(confirmSlug.trim() === company.slug ? {} : { slug: t('confirm', { address }) }),
    };
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    run(
      platformCompaniesService.suspend(company.id, {
        reason: reason.trim(),
        sendReason,
        confirmSlug: confirmSlug.trim(),
      }),
      onDone,
    );
  };
  return (
    <PanelDialog
      title={t('title', { name: company.name })}
      onClose={onClose}
      footer={
        <Footer label={t('action')} tone="danger" saving={saving} onSave={save} onClose={onClose} />
      }
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Alert tone="warning">{t('body', { users: company.usage.users })}</Alert>
      <p>{t('late')}</p>
      <ReasonField
        label={t('reason')}
        max={PLATFORM_LIMITS.suspensionReasonMax}
        value={reason}
        error={errors.reason}
        onChange={setReason}
      />
      <Checkbox
        id={`${id}-send`}
        label={t('send')}
        checked={sendReason}
        onChange={(event) => setSendReason(event.target.checked)}
      />
      <FormField
        id={`${id}-slug`}
        label={t('confirm', { address })}
        required
        requiredLabel={tc('required')}
        error={errors.slug ?? null}
      >
        <Input
          id={`${id}-slug`}
          dir="ltr"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={100}
          value={confirmSlug}
          invalid={errors.slug !== undefined}
          aria-describedby={errors.slug ? `${id}-slug-error` : undefined}
          onChange={(event) => setConfirmSlug(event.target.value)}
        />
      </FormField>
    </PanelDialog>
  );
}

export function LiftDialog({ company, onClose, onDone }: CompanyDialogProps) {
  const t = useTranslations('platformCompanies.lift');
  const { run, saving, error } = useSave();
  const [note, setNote] = useState('');
  return (
    <PanelDialog
      title={t('title', { name: company.name })}
      onClose={onClose}
      footer={
        <Footer
          label={t('action')}
          saving={saving}
          onClose={onClose}
          onSave={() => run(platformCompaniesService.lift(company.id, { note }), onDone)}
        />
      }
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <p>{t('body')}</p>
      <ReasonField
        label={t('note')}
        required={false}
        max={PLATFORM_LIMITS.liftNoteMax}
        value={note}
        onChange={setNote}
      />
    </PanelDialog>
  );
}

/** US-116: the new end with its weekday, before it is confirmed. */
export function ExtendTrialDialog({
  company,
  trialEndsAt,
  onClose,
  onDone,
}: CompanyDialogProps & { trialEndsAt: number }) {
  const t = useTranslations('platformCompanies.extend');
  const format = useFormatter();
  const id = useId();
  const { run, saving, error } = useSave();
  const max = Math.min(PLATFORM_LIMITS.extensionDaysMax, company.trial.daysLeft);
  const [openedAt] = useState(() => Date.now());
  const [days, setDays] = useState(String(Math.min(14, max)));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ days?: string; reason?: string }>({});
  const count = /^\d{1,2}$/.test(days) ? Number(days) : 0;
  const valid = count >= 1 && count <= max;
  const pending = company.payments.find((payment) => payment.status === 'pending');
  const save = () => {
    const found = {
      ...(valid ? {} : { days: t('limit', { days: max }) }),
      ...(reason.trim().length < PLATFORM_LIMITS.extensionReasonMin
        ? { reason: t('reasonMissing') }
        : {}),
    };
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    run(
      platformCompaniesService.extendTrial(company.id, {
        days: count,
        reason: reason.trim(),
        expectedTrialEnd: trialEndsAt,
      }),
      onDone,
    );
  };
  return (
    <PanelDialog
      title={t('title', { name: company.name })}
      onClose={onClose}
      footer={<Footer label={t('action')} saving={saving} onSave={save} onClose={onClose} />}
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <FormField
        id={`${id}-days`}
        label={t('days')}
        required
        error={errors.days ?? null}
        hint={<p className="text-sm text-muted-foreground">{t('limit', { days: max })}</p>}
      >
        <Input
          id={`${id}-days`}
          data-autofocus
          type="number"
          inputMode="numeric"
          dir="ltr"
          min={1}
          max={max}
          value={days}
          invalid={errors.days !== undefined}
          aria-describedby={errors.days ? `${id}-days-error` : undefined}
          onChange={(event) => setDays(event.target.value)}
        />
      </FormField>
      {valid ? (
        <p role="status" className="rounded-lg bg-info-surface p-4 font-medium text-info-foreground">
          {t('newEnd', {
            date: format.dateTime(
              extendedTrialEnd(trialEndsAt, count, openedAt, company.timeZone),
              { dateStyle: 'full', timeZone: company.timeZone },
            ),
            zone: `\u2066${company.timeZone}\u2069`,
          })}
        </p>
      ) : null}
      {pending ? (
        <Alert tone="info">
          {t('pending')}{' '}
          <Link href={`/platform/payments/${pending.id}`} className="font-medium underline">
            {t('openPayment')}
          </Link>
        </Alert>
      ) : null}
      <ReasonField
        label={t('reason')}
        hint={t('reasonHint')}
        max={PLATFORM_LIMITS.extensionReasonMax}
        value={reason}
        error={errors.reason}
        onChange={setReason}
      />
    </PanelDialog>
  );
}
