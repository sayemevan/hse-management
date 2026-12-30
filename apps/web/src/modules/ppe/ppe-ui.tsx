'use client';

import type { PpeIssueDto } from '@hse/shared';
import { AlertTriangle, CheckCircle2, Clock, Undo2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { useDateFormat } from '@/modules/i18n/use-date-format';
import { cn } from '@/utils/cn';

/** Item names in the reader's language. */
export function usePpeName(): (item: { itemNameEn: string; itemNameAr: string } | { nameEn: string; nameAr: string }) => string {
  const arabic = useLocale().startsWith('ar');
  return useCallback(
    (item) => {
      const [en, ar] = 'itemNameEn' in item ? [item.itemNameEn, item.itemNameAr] : [item.nameEn, item.nameAr];
      return (arabic ? ar : en) || en || ar;
    },
    [arabic],
  );
}

/** T-125: "In use", "Expires in 5 days", "Expired 2 days ago", or the closed status — in words and an icon. */
export function PpeStateBadge({ issue }: { issue: PpeIssueDto }) {
  const t = useTranslations('ppe.state');
  if (issue.status !== 'issued') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
        <Undo2 aria-hidden className="size-3.5" />
        {t(`status.${issue.status}`)}
      </span>
    );
  }
  const days = issue.daysLeft ?? 0;
  const Icon = issue.state === 'expired' ? AlertTriangle : issue.state === 'expiring' ? Clock : CheckCircle2;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        issue.state === 'expired'
          ? 'border-danger text-danger'
          : issue.state === 'expiring'
            ? 'border-warning text-warning-foreground'
            : 'border-success text-success',
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {issue.state === 'expired'
        ? days === 0
          ? t('expiredToday')
          : t('expired', { count: -days })
        : issue.state === 'expiring'
          ? t('expiring', { count: days })
          : t('inUse')}
    </span>
  );
}

export function IssueLine({ issue, children }: { issue: PpeIssueDto; children?: React.ReactNode }) {
  const t = useTranslations('ppe.issue');
  const name = usePpeName();
  const { calendarDate } = useDateFormat();
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium">
          {name(issue)}
          {issue.size ? (
            <bdi dir="ltr" className="ms-2 text-sm text-muted-foreground">
              {issue.size}
            </bdi>
          ) : null}
          {issue.quantity > 1 ? <span className="ms-2 text-sm text-muted-foreground">× {issue.quantity}</span> : null}
        </span>
        <span className="text-sm text-muted-foreground">
          {t('issuedOn', { date: calendarDate(issue.issuedOn) })}
          {issue.expiresOn ? ` · ${t('expiresOn', { date: calendarDate(issue.expiresOn) })}` : ` · ${t('noExpiry')}`}
          {issue.serial ? (
            <>
              {' · '}
              <bdi dir="ltr" className="font-mono">
                {issue.serial}
              </bdi>
            </>
          ) : null}
        </span>
        {issue.returnedOn ? (
          <span className="text-xs text-muted-foreground">
            {t('returned', { date: calendarDate(issue.returnedOn), condition: issue.returnCondition ? t(`condition.${issue.returnCondition}`) : '' })}
          </span>
        ) : null}
        {issue.replacedReason ? <span className="text-xs text-muted-foreground">{t(`reason.${issue.replacedReason}`)}</span> : null}
        {issue.voidReason ? (
          <span className="text-xs text-muted-foreground">
            <bdi>{issue.voidReason}</bdi>
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PpeStateBadge issue={issue} />
        {children}
      </div>
    </div>
  );
}
