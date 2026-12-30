import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { EmergencyScreen } from '@/modules/emergency/emergency-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('emergency'))('title') };
}

/** PLT-42: the project's Emergency tab. */
export default function Page() {
  return (
    <Suspense>
      <EmergencyScreen />
    </Suspense>
  );
}
