import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ProjectEquipmentScreen } from '@/modules/equipment/project-equipment-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('equipment.list'))('title') };
}

/** PLT-40: the project's Equipment tab. */
export default function Page() {
  return (
    <Suspense>
      <ProjectEquipmentScreen />
    </Suspense>
  );
}
