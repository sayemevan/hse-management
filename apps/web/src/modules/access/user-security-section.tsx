'use client';

import type { UserDetailDto, UserDeviceDto } from '@hse/shared';
import { KeyRound, LockOpen, LogOut, MonitorSmartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useId, useState } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useLoad } from '@/modules/app/use-load';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { useErrorMessage } from '@/modules/i18n/use-error-message';
import { LockLeft } from '@/modules/users/lock-left';

import { accessService } from './access.service';

type Dialog = { kind: 'unlock' | 'reset' | 'all' } | { kind: 'one'; device: UserDeviceDto };

/** US-115: the lock, a reset link and the signed-in devices. No IP address, no link, no password. */
export function UserSecuritySection({
  detail,
  onReload,
}: {
  detail: UserDetailDto;
  /** Reads the user again, after the lock ended. */
  onReload: () => Promise<void>;
}) {
  const t = useTranslations('userAccess.security');
  const ts = useTranslations('sessions');
  const tc = useTranslations('common');
  const errorMessage = useErrorMessage();
  const { dateTime } = useDateFormat();
  const checkboxId = useId();
  const devices = useLoad(
    useCallback(() => accessService.devices(detail.id), [detail.id]),
    detail.id,
  );
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [blockCurrent, setBlockCurrent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const may = (action: UserDetailDto['actions'][number]) => detail.actions.includes(action);

  const run = async (work: () => Promise<string>) => {
    setDialog(null);
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ tone: 'success', text: await work() });
    } catch (error) {
      setNotice({ tone: 'danger', text: errorMessage(error) });
    } finally {
      setBusy(false);
      devices.reload();
    }
  };

  const confirm = () => {
    if (!dialog) return;
    void run(async () => {
      switch (dialog.kind) {
        case 'unlock':
          await accessService.unlock(detail.id);
          await onReload();
          return t('unlocked');
        case 'reset': {
          const { sentTo } = await accessService.resetPassword(detail.id, blockCurrent);
          return t('linkSent', { email: `\u2066${sentTo}\u2069` });
        }
        case 'all':
          await accessService.endSessions(detail.id, null);
          return t('allSignedOut');
        case 'one':
          await accessService.endSessions(detail.id, dialog.device.id);
          return ts('ended');
      }
    });
  };

  const deviceName = (device: UserDeviceDto) =>
    ts.has(`deviceLabels.${device.deviceLabel}` as 'deviceLabels.Mac')
      ? ts(`deviceLabels.${device.deviceLabel}` as 'deviceLabels.Mac')
      : device.deviceLabel;
  const kind = dialog?.kind ?? 'unlock';

  return (
    <section className="flex flex-col gap-3" aria-labelledby="security-title">
      <h2 id="security-title" className="text-lg font-semibold">
        {t('title')}
      </h2>
      {notice ? <Alert tone={notice.tone}>{notice.text}</Alert> : null}
      <Card className="flex flex-col gap-4">
        <LockLeft until={detail.lockedUntil} />
        <div className="flex flex-wrap gap-2">
          {may('unlock') ? (
            <Button variant="secondary" disabled={busy} onClick={() => setDialog({ kind: 'unlock' })}>
              <LockOpen aria-hidden className="size-5" />
              {t('unlock.action')}
            </Button>
          ) : null}
          {may('reset_password') ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setBlockCurrent(false);
                setDialog({ kind: 'reset' });
              }}
            >
              <KeyRound aria-hidden className="size-5" />
              {t('reset.action')}
            </Button>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-medium">{t('devices')}</h3>
          {devices.status !== 'ready' ? (
            <LoadStatus
              error={devices.status === 'error' ? devices.error : undefined}
              onRetry={devices.reload}
            />
          ) : devices.value.length === 0 ? (
            <p className="text-muted-foreground">{t('noDevices')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {devices.value.map((device) => (
                <li key={device.id} className="flex flex-wrap items-center gap-3 py-3">
                  <MonitorSmartphone aria-hidden className="size-5 text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{deviceName(device)}</span>
                    <span className="text-sm text-muted-foreground">
                      <bdi>
                        {device.browser === 'Unknown browser'
                          ? ts('browsers.Unknown browser')
                          : device.browser}
                      </bdi>
                      {' · '}
                      {ts('lastActive', { time: dateTime(device.lastActivityAt) })}
                    </span>
                  </span>
                  {may('end_sessions') ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={ts('signOutDevice', { device: deviceName(device) })}
                      onClick={() => setDialog({ kind: 'one', device })}
                    >
                      <LogOut aria-hidden className="size-4 rtl:-scale-x-100" />
                      {ts('signOut')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {may('end_sessions') && devices.status === 'ready' && devices.value.length > 1 ? (
            <Button
              variant="secondary"
              className="self-start"
              disabled={busy}
              onClick={() => setDialog({ kind: 'all' })}
            >
              {t('all.action')}
            </Button>
          ) : null}
        </div>
      </Card>
      <ConfirmDialog
        open={dialog !== null}
        title={t(`${kind}.title`, { name: detail.fullName })}
        body={t(`${kind}.body`, { name: detail.fullName })}
        confirmLabel={t(`${kind}.action`)}
        cancelLabel={tc('cancel')}
        onConfirm={confirm}
        onCancel={() => setDialog(null)}
      >
        {kind === 'reset' ? (
          <div>
            <Checkbox
              id={checkboxId}
              label={t('reset.block')}
              checked={blockCurrent}
              onChange={(event) => setBlockCurrent(event.target.checked)}
            />
            <p className="ps-8 text-sm text-muted-foreground">{t('reset.blockHint')}</p>
          </div>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
