import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RequirePermission } from '@/modules/auth/require-permission';
import { EquipmentSettingsScreen } from '@/modules/equipment/equipment-settings-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('equipment.settings'))('title') };
}

/** US-095: equipment categories. */
export default function Page() {
  return (
    <RequirePermission permission="equipment.settings.manage">
      <Suspense>
        <EquipmentSettingsScreen />
      </Suspense>
    </RequirePermission>
  );
}
