'use client';

import {
  ErrorCode,
  fullNameSchema,
  type OpenWorkGroupDto,
  phoneSchema,
  USER_LIMITS,
  type UserDetailDto,
} from '@hse/shared';
import { Archive, Ban, Pencil, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback, useId, useState } from 'react';

import { FormField } from '@/components/form/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useLoad } from '@/modules/app/use-load';
import { PanelDialog } from '@/modules/filters/panel-dialog';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { UserStatusBadge } from '@/modules/users/user-status-badge';
import { ApiClientError } from '@/services/api-client';

import { accessService } from './access.service';

const CHANGES = ['suspend', 'reactivate', 'archive', 'restore'] as const;
type StatusChange = (typeof CHANGES)[number];
const ICONS = { suspend: Ban, reactivate: RotateCcw, archive: Archive, restore: RotateCcw };

/** US-082: the user's status, who changed it and why, and the changes this reader may make. */
export function UserStatusSection({
  detail,
  onChange,
  onNotice,
}: {
  detail: UserDetailDto;
  onChange: (detail: UserDetailDto) => void;
  onNotice: (text: string) => void;
}) {
  const t = useTranslations('userAccess.status');
  const { dateTime } = useDateFormat();
  const [dialog, setDialog] = useState<StatusChange | 'edit' | null>(null);
  const changes = CHANGES.filter((change) => detail.actions.includes(change));
  const done = (next: UserDetailDto, text: string) => {
    setDialog(null);
    onChange(next);
    onNotice(text);
  };

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold text-muted-foreground">{t('title')}</h2>
        <span>
          <UserStatusBadge status={detail.status} />
        </span>
        {detail.statusChangedAt !== null ? (
          <span className="text-sm text-muted-foreground">
            {detail.statusChangedByName
              ? t('changedBy', {
                  name: detail.statusChangedByName,
                  date: dateTime(detail.statusChangedAt),
                })
              : dateTime(detail.statusChangedAt)}
          </span>
        ) : null}
        {detail.statusReason ? (
          <p className="break-words">
            {t('reasonLine')} <bdi>{detail.statusReason}</bdi>
          </p>
        ) : null}
        {detail.blockedBy === 'last_administrator' ? (
          <p className="text-sm">{t('lastAdministrator')}</p>
        ) : null}
      </div>
      {changes.length > 0 || detail.actions.includes('edit') ? (
        <div className="flex flex-wrap gap-2">
          {detail.actions.includes('edit') ? (
            <Button variant="secondary" onClick={() => setDialog('edit')}>
              <Pencil aria-hidden className="size-5" />
              {t('edit')}
            </Button>
          ) : null}
          {changes.map((change) => {
            const Icon = ICONS[change];
            return (
              <Button key={change} variant="secondary" onClick={() => setDialog(change)}>
                <Icon aria-hidden className="size-5" />
                {t(`${change}.action`)}
              </Button>
            );
          })}
        </div>
      ) : null}
      {dialog === 'edit' ? (
        <EditDialog detail={detail} onClose={() => setDialog(null)} onDone={done} />
      ) : dialog ? (
        <StatusDialog
          change={dialog}
          detail={detail}
          onClose={() => setDialog(null)}
          onDone={done}
          onStale={onChange}
        />
      ) : null}
    </Card>
  );
}

function StatusDialog({
  change,
  detail,
  onClose,
  onDone,
  onStale,
}: {
  change: StatusChange;
  detail: UserDetailDto;
  onClose: () => void;
  onDone: (detail: UserDetailDto, text: string) => void;
  onStale: (detail: UserDetailDto) => void;
}) {
  const t = useTranslations('userAccess.status');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const id = useId();
  const ends = change === 'suspend' || change === 'archive';
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (ends && reason.trim().length < USER_LIMITS.reasonMin) {
      setReasonError(t('reasonMissing'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const next = await accessService.changeStatus(detail.id, change, {
        expectedStatus: detail.status,
        ...(ends ? { reason: reason.trim() } : {}),
      });
      onDone(next, t(`${change}.done`, { name: next.fullName }));
    } catch (failure) {
      setError(errorMessage(failure));
      // The page shows the present status behind the message.
      if (failure instanceof ApiClientError && failure.code === ErrorCode.USER_STATUS_CONFLICT) {
        await accessService.user(detail.id).then(onStale, () => undefined);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <PanelDialog
      title={t(`${change}.title`, { name: detail.fullName })}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button variant={ends ? 'danger' : 'primary'} disabled={saving} onClick={() => void save()}>
            {saving ? <Spinner /> : null}
            {t(`${change}.action`)}
          </Button>
        </>
      }
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <p>{t(`${change}.body`, { name: detail.fullName })}</p>
      {ends ? (
        <>
          <OpenWork userId={detail.id} name={detail.fullName} />
          <FormField
            id={id}
            label={t('reason')}
            required
            requiredLabel={tc('required')}
            error={reasonError}
            hint={<p className="text-sm text-muted-foreground">{t('reasonHint')}</p>}
          >
            <Textarea
              id={id}
              dir="auto"
              className="min-h-24"
              maxLength={USER_LIMITS.reasonMax}
              value={reason}
              invalid={reasonError !== null}
              aria-describedby={reasonError ? `${id}-error` : undefined}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError(null);
              }}
            />
          </FormField>
        </>
      ) : null}
    </PanelDialog>
  );
}

/** US-082 FR-7. If it can't be counted, the dialog says so and the change is still possible. */
function OpenWork({ userId, name }: { userId: string; name: string }) {
  const t = useTranslations('userAccess.openWork');
  const work = useLoad(
    useCallback(() => accessService.openWork(userId), [userId]),
    userId,
  );
  if (work.status === 'loading') {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        {t('loading')}
      </p>
    );
  }
  if (work.status === 'error') return <Alert tone="warning">{t('failed')}</Alert>;
  const { actions, inspections, investigations } = work.value;
  if (actions.total + inspections.total + investigations.total === 0) {
    return <p className="text-sm text-muted-foreground">{t('none', { name })}</p>;
  }
  const line = (label: string, group: OpenWorkGroupDto, href: (projectId: string) => string) =>
    group.total > 0 ? (
      <li>
        {label}{' '}
        {group.projects.map((project, index): ReactNode => (
          <span key={project.id}>
            {index > 0 ? ' · ' : null}
            <Link
              href={href(project.id)}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              <bdi dir="ltr">
                {project.code} ({project.count})
              </bdi>
            </Link>
          </span>
        ))}
      </li>
    ) : null;
  const person = encodeURIComponent(userId);
  return (
    <div className="rounded-lg bg-warning-surface p-4 text-warning-foreground">
      <p className="font-medium">{t('title', { name })}</p>
      <ul className="mt-1 list-disc ps-5">
        {line(
          t('actions', { count: actions.total }),
          actions,
          (id) => `/projects/${id}/actions?owner=${person}`,
        )}
        {line(
          t('inspections', { count: inspections.total }),
          inspections,
          (id) => `/projects/${id}/inspections?inspector=${person}`,
        )}
        {line(
          t('investigations', { count: investigations.total }),
          investigations,
          (id) => `/projects/${id}/safety-events`,
        )}
      </ul>
    </div>
  );
}

/** O-361: name and phone. */
function EditDialog({
  detail,
  onClose,
  onDone,
}: {
  detail: UserDetailDto;
  onClose: () => void;
  onDone: (detail: UserDetailDto, text: string) => void;
}) {
  const t = useTranslations('userAccess.status');
  const tu = useTranslations('users');
  const tp = useTranslations('profile');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const id = useId();
  const [fullName, setFullName] = useState(detail.fullName);
  const [phone, setPhone] = useState(detail.phone ?? '');
  const [errors, setErrors] = useState<{ fullName?: string; phone?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const found = {
      ...(fullNameSchema.safeParse(fullName).success ? {} : { fullName: tu('nameInvalid') }),
      ...(phone.trim() === '' || phoneSchema.safeParse(phone).success
        ? {}
        : { phone: tp('phoneInvalid') }),
    };
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    setError(null);
    try {
      const next = await accessService.updateDetails(detail.id, {
        fullName,
        phone: phone.trim() || null,
      });
      onDone(next, t('saved'));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  };

  return (
    <PanelDialog
      title={t('editTitle')}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {tc('cancel')}
          </Button>
          <Button disabled={saving} onClick={() => void save()}>
            {saving ? <Spinner /> : null}
            {tc('save')}
          </Button>
        </>
      }
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <FormField
        id={`${id}-name`}
        label={tu('fullName')}
        required
        requiredLabel={tc('required')}
        error={errors.fullName ?? null}
      >
        <Input
          id={`${id}-name`}
          data-autofocus
          dir="auto"
          maxLength={100}
          value={fullName}
          invalid={errors.fullName !== undefined}
          aria-describedby={errors.fullName ? `${id}-name-error` : undefined}
          onChange={(event) => setFullName(event.target.value)}
        />
      </FormField>
      <FormField id={`${id}-phone`} label={t('phone')} error={errors.phone ?? null}>
        <Input
          id={`${id}-phone`}
          type="tel"
          inputMode="tel"
          dir="ltr"
          autoComplete="off"
          maxLength={30}
          value={phone}
          invalid={errors.phone !== undefined}
          aria-describedby={errors.phone ? `${id}-phone-error` : undefined}
          onChange={(event) => setPhone(event.target.value)}
        />
      </FormField>
    </PanelDialog>
  );
}
