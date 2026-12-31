'use client';

import type { UserListStatus } from '@hse/shared';
import { Archive, Ban, CircleCheck, Hourglass, Lock, TimerOff } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { cn } from '@/utils/cn';

const STYLES: Record<UserListStatus, { Icon: typeof Ban; className: string }> = {
  active: { Icon: CircleCheck, className: 'bg-success-surface text-success-foreground' },
  invitation_pending: { Icon: Hourglass, className: 'bg-info-surface text-info-foreground' },
  invitation_expired: { Icon: TimerOff, className: 'bg-warning-surface text-warning-foreground' },
  suspended: { Icon: Ban, className: 'bg-danger-surface text-danger-foreground' },
  locked: { Icon: Lock, className: 'bg-danger-surface text-danger-foreground' },
  archived: { Icon: Archive, className: 'bg-muted text-muted-foreground' },
};

/** A user's status as a word with an icon, never by colour alone (US-082). */
export function UserStatusBadge({ status }: { status: string }) {
  const t = useTranslations('users.status');
  const known: UserListStatus =
    status in STYLES ? (status as UserListStatus) : status === 'invited' ? 'invitation_pending' : 'active';
  const { Icon, className } = STYLES[known];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {t(known)}
    </span>
  );
}
