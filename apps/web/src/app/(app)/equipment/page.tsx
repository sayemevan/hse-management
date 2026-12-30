import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RequirePermission } from '@/modules/auth/require-permission';
import { EquipmentRegisterScreen } from '@/modules/equipment/project-equipment-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('equipment.register'))('title') };
}

/** O-283: the company register; the API requires equipment.manage. */
export default function Page() {
  return (
    <RequirePermission permission="equipment.manage">
      <Suspense>
        <EquipmentRegisterScreen />
      </Suspense>
    </RequirePermission>
  );
}
