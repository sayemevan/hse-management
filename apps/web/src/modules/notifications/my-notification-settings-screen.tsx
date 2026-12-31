'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { useAuth } from '@/modules/auth/auth-provider';

import { NotificationPreferences } from './notification-preferences';

/** Profile → Notifications (PLT-48). */
export function MyNotificationSettingsScreen() {
  const t = useTranslations('notificationSettings');
  const tp = useTranslations('profile');
  const { user } = useAuth();
  if (!user) return null;
  return (
    <div className="flex flex-col gap-4">
      <Link href="/profile" className="text-sm text-primary hover:underline">
        {tp('title')}
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-muted-foreground">
          {t.rich('emailsTo', { email: () => <bdi dir="ltr">{user.email}</bdi> })}
        </p>
        <p className="text-muted-foreground">{t('summaryHint')}</p>
      </div>
      <NotificationPreferences scope="own" />
    </div>
  );
}
