import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { EmergencyPlanScreen } from '@/modules/emergency/plan-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('emergency.plan'))('title') };
}

/** US-107: the emergency response plan. */
export default function Page() {
  return (
    <Suspense>
      <EmergencyPlanScreen />
    </Suspense>
  );
}
