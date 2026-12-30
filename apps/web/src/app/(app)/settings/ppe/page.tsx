import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { RequirePermission } from '@/modules/auth/require-permission';
import { PpeSettingsScreen } from '@/modules/ppe/ppe-settings-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('ppe.settings'))('title') };
}

/** US-091: PPE categories and catalogue. */
export default function Page() {
  return (
    <RequirePermission permission="ppe.settings.manage">
      <PpeSettingsScreen />
    </RequirePermission>
  );
}
