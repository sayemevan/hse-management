import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RequirePermission } from '@/modules/auth/require-permission';
import { EquipmentScreen } from '@/modules/equipment/equipment-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('equipment.page'))('title') };
}

/** O-283: one item, also when it is on no project or retired. */
export default function Page() {
  return (
    <RequirePermission permission="equipment.manage">
      <Suspense>
        <EquipmentScreen projectId={null} />
      </Suspense>
    </RequirePermission>
  );
}
