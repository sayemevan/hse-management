'use client';

import { type NotificationDto, notificationSentence } from '@hse/shared';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { useDateFormat } from '@/modules/i18n/use-date-format';

/** The sentence of a notification in the reader's language, from the shared source (T-185). */
export function useNotificationText(): (notification: NotificationDto) => string {
  const { options } = useDateFormat();
  return useCallback(
    (notification: NotificationDto) =>
      notificationSentence(notification, {
        ...options,
        locale: options.locale === 'ar' ? 'ar' : 'en',
      }),
    [options],
  );
}

/** "5 min ago", "2 h ago", "3 days ago", or the date after a week. */
export function useRelativeTime(): (time: number) => string {
  const t = useTranslations('notifications');
  const { dateTime } = useDateFormat();
  return useCallback(
    (time: number) => {
      const minutes = Math.floor((Date.now() - time) / 60_000);
      if (minutes < 1) return t('justNow');
      if (minutes < 60) return t('minutesAgo', { count: minutes });
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return t('hoursAgo', { count: hours });
      const days = Math.floor(hours / 24);
      if (days < 7) return t('daysAgo', { count: days });
      return dateTime(time);
    },
    [t, dateTime],
  );
}
