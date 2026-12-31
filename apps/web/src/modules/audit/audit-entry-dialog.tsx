'use client';

import type { AuditEntryDetailDto, AuditEntryDto } from '@hse/shared';
import { EyeOff, History } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type ReactNode, useCallback } from 'react';

import { LoadStatus } from '@/components/layout/load-status';
import { Button, buttonVariants } from '@/components/ui/button';
import { useLoad } from '@/modules/app/use-load';
import { PanelDialog } from '@/modules/filters/panel-dialog';

import { auditService, type AuditScope } from './audit.service';
import { EntryActor, OutcomeMark, RecordName } from './audit-ui';
import { useAuditText } from './use-audit-text';

/** One entry with its values side by side (PLT-47). The server decides what may be shown. */
export function AuditEntryDialog({
  scope,
  entry,
  formatTime,
  onClose,
  onRecord,
}: {
  scope: AuditScope;
  entry: AuditEntryDto;
  formatTime: (time: number) => string;
  onClose: () => void;
  onRecord: (entity: string) => void;
}) {
  const t = useTranslations('auditLog');
  const text = useAuditText();
  const detail = useLoad(
    useCallback(() => auditService.entry(scope, entry.id), [scope, entry.id]),
    entry.id,
  );
  const { record } = entry;
  return (
    <PanelDialog
      title={text.action(entry.action)}
      onClose={onClose}
      footer={
        record ? (
          <>
            <Button variant="secondary" onClick={() => onRecord(`${record.type}:${record.id}`)}>
              <History aria-hidden className="size-5" />
              {t('allOfRecord')}
            </Button>
            {record.route ? (
              <Link href={record.route} className={buttonVariants()}>
                {t('openRecord')}
              </Link>
            ) : null}
          </>
        ) : undefined
      }
    >
      <dl className="flex flex-col gap-2">
        <Line label={t('columns.time')}>
          {formatTime(entry.at)}
        </Line>
        <Line label={t('columns.person')}>
          <EntryActor entry={entry} />
        </Line>
        {record ? (
          <Line label={t('columns.record')}>
            <RecordName record={record} />
          </Line>
        ) : null}
        {entry.project ? (
          <Line label={t('columns.project')}>
            <bdi dir="ltr">{entry.project.code}</bdi>
          </Line>
        ) : null}
        {entry.company ? (
          <Line label={t('columns.company')}>
            <bdi>{entry.company.name}</bdi>
          </Line>
        ) : null}
        {entry.outcome === 'failure' ? (
          <Line label={t('columns.outcome')}>
            <OutcomeMark />
          </Line>
        ) : null}
        {detail.status === 'ready' && detail.value.device ? (
          <Line label={t('device')}>
            <Device device={detail.value.device} />
          </Line>
        ) : null}
      </dl>
      {detail.status === 'ready' ? (
        <Values detail={detail.value} />
      ) : (
        <LoadStatus
          error={detail.status === 'error' ? detail.error : undefined}
          onRetry={detail.reload}
        />
      )}
    </PanelDialog>
  );
}

function Device({ device }: { device: NonNullable<AuditEntryDetailDto['device']> }) {
  const t = useTranslations('sessions');
  const known = `deviceLabels.${device.label ?? ''}` as 'deviceLabels.Mac';
  const rest = [device.browser, device.ipAddress].filter(Boolean).join(' · ');
  return (
    <>
      {device.label ? (t.has(known) ? t(known) : device.label) : null}
      {device.label && rest ? ' · ' : null}
      <bdi dir="ltr">{rest}</bdi>
    </>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:gap-4">
      <dt className="text-sm text-muted-foreground sm:w-28 sm:shrink-0">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Values({ detail }: { detail: AuditEntryDetailDto }) {
  const t = useTranslations('auditLog');
  const text = useAuditText();
  if (detail.hidden) {
    return (
      <p className="flex items-center gap-2 rounded-lg bg-muted p-4 text-muted-foreground">
        <EyeOff aria-hidden className="size-5" />
        {t('hidden')}
      </p>
    );
  }
  if (detail.truncated) {
    return (
      <div className="flex flex-col gap-2">
        <p className="rounded-lg bg-muted p-4">{t('tooLong')}</p>
        {detail.cut ? (
          <pre dir="ltr" className="max-h-60 overflow-auto rounded-lg border border-border p-3 text-xs whitespace-pre-wrap">
            {detail.cut}
          </pre>
        ) : null}
      </div>
    );
  }
  if (detail.values.length === 0) return <p className="text-muted-foreground">{t('noValues')}</p>;
  const ofRole = detail.action.startsWith('role.permissions');
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full table-fixed text-sm">
        <thead className="bg-muted text-muted-foreground">
          <tr>
            {(['field', 'before', 'after'] as const).map((column) => (
              <th key={column} scope="col" className="px-3 py-2 text-start font-medium">
                {t(`values_${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {detail.values.map((row) => (
            <tr key={row.key} className="border-t border-border align-top">
              <th scope="row" className="px-3 py-2 text-start font-medium break-words">
                {text.field(row.key)}
              </th>
              {row.masked ? (
                <td colSpan={2} className="px-3 py-2 text-muted-foreground">
                  {t('changed')}
                </td>
              ) : (
                <>
                  <td className="px-3 py-2 break-words">
                    <bdi>{text.value(row.key, row.before, ofRole)}</bdi>
                  </td>
                  <td className="px-3 py-2 break-words">
                    <bdi>{text.value(row.key, row.after, ofRole)}</bdi>
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
