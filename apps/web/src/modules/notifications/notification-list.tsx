'use client';

import { notificationCategory, type NotificationDto } from '@hse/shared';
import { MailOpen } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSave } from '@/modules/app/use-save';
import { useDateFormat } from '@/modules/i18n/use-date-format';
import { cn } from '@/utils/cn';

import { CategoryLabel } from './notification-category';
import { notificationsService } from './notifications.service';
import { useNotificationText, useRelativeTime } from './use-notification-text';

/** Notification rows shared by the bell panel and the Notifications page (PLT-17). */
export function NotificationList({
  items,
  onOpened,
  onUnread,
}: {
  items: NotificationDto[];
  onOpened?: () => void;
  /** Offers "Mark as unread" (US-071). */
  onUnread?: (id: string) => void;
}) {
  const t = useTranslations('notifications');
  const text = useNotificationText();
  const relative = useRelativeTime();
  const { dateTime } = useDateFormat();
  const router = useRouter();
  const [opening, setOpening] = useState<string | null>(null);
  const { error, saving, run } = useSave();

  const open = async (item: NotificationDto) => {
    setOpening(item.id);
    try {
      const result = await notificationsService.open(item.id);
      onOpened?.();
      if (!result.access) router.push('/notifications/no-access');
      else if (result.route) router.push(result.route);
    } finally {
      setOpening(null);
    }
  };

  if (items.length === 0) {
    return <p className="p-4 text-center text-muted-foreground">{t('empty')}</p>;
  }
  return (
    <>
    {error ? <Alert tone="danger">{error}</Alert> : null}
    <ul className="divide-y divide-border">
      {items.map((item) => {
        const unread = item.readAt === null;
        return (
          <li key={item.id} className="flex items-center">
            <button
              type="button"
              disabled={opening === item.id}
              onClick={() => void open(item)}
              className="flex min-h-12 min-w-0 flex-1 items-start gap-3 p-3 text-start hover:bg-muted focus-visible:outline-2"
            >
              <span
                aria-hidden
                className={cn(
                  'mt-2 size-2 shrink-0 rounded-full',
                  unread ? 'bg-primary' : 'bg-transparent',
                )}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-1 break-words">
                <span className={cn(unread && 'font-semibold')}>
                  {unread ? <span className="sr-only">{t('unreadLabel')} </span> : null}
                  {text(item)}
                </span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                  <CategoryLabel category={notificationCategory(item.type)} />
                  {item.actorName ? <bdi>{item.actorName}</bdi> : null}
                  <time
                    dateTime={new Date(item.createdAt).toISOString()}
                    title={dateTime(item.createdAt)}
                  >
                    {relative(item.createdAt)}
                  </time>
                </span>
              </span>
            </button>
            {onUnread && !unread ? (
              <Button
                variant="ghost"
                size="icon"
                disabled={saving}
                aria-label={t('markUnread', { text: text(item) })}
                title={t('markUnreadShort')}
                onClick={() => {
                  run(notificationsService.markUnread(item.id), () => {
                    onUnread(item.id);
                  });
                }}
              >
                <MailOpen aria-hidden className="size-5" />
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
    </>
  );
}
