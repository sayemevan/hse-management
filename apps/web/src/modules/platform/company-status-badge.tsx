'use client';

import type { PlatformCompanyStatus, SubscriptionState } from '@hse/shared';
import { Ban, CircleCheck, Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { SubscriptionStateBadge } from '@/modules/billing/status-badges';
import { cn } from '@/utils/cn';

const STYLES = {
  active: { Icon: CircleCheck, className: 'bg-success-surface text-success-foreground' },
  read_only: { Icon: Lock, className: 'bg-warning-surface text-warning-foreground' },
  suspended: { Icon: Ban, className: 'bg-danger-surface text-danger-foreground' },
} as const;

export function CompanyStatusBadge({ status }: { status: PlatformCompanyStatus }) {
  const t = useTranslations('platformCompanies.status');
  const { Icon, className } = STYLES[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap',
        className,
      )}
    >
      <Icon aria-hidden className="size-4" />
      {t(status)}
    </span>
  );
}

/** Both states may read "Active", so each has its name in front. */
export function CompanyStates({
  status,
  state,
}: {
  status: PlatformCompanyStatus;
  state: SubscriptionState;
}) {
  const t = useTranslations('platformCompanies.columns');
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
      <span className="inline-flex items-center gap-2">
        {t('company')}
        <CompanyStatusBadge status={status} />
      </span>
      <span className="inline-flex items-center gap-2">
        {t('subscription')}
        <SubscriptionStateBadge state={state} />
      </span>
    </span>
  );
}
