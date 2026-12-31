import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { NotificationOpenScreen } from '@/modules/notifications/notification-open-screen';
import { CompanyOnly } from '@/modules/tenant/company-only';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('notifications'))('title') };
}

/** US-072: where the links in emails arrive. */
export default function OpenNotificationPage() {
  return (
    <CompanyOnly>
      <NotificationOpenScreen />
    </CompanyOnly>
  );
}
