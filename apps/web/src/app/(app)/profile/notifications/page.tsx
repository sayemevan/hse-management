import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { MyNotificationSettingsScreen } from '@/modules/notifications/my-notification-settings-screen';
import { CompanyOnly } from '@/modules/tenant/company-only';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('notificationSettings'))('title') };
}

/** PLT-48 */
export default function MyNotificationSettingsPage() {
  return (
    <CompanyOnly>
      <MyNotificationSettingsScreen />
    </CompanyOnly>
  );
}
