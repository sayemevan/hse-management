import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ProjectEquipmentItemScreen } from '@/modules/equipment/equipment-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('equipment.page'))('title') };
}

/** US-095 – US-100: one item on this project. */
export default function Page() {
  return (
    <Suspense>
      <ProjectEquipmentItemScreen />
    </Suspense>
  );
}
