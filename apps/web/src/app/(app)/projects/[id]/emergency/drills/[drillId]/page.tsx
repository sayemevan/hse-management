import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { DrillScreen } from '@/modules/emergency/drill-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('emergency.drills'))('recordTitle') };
}

/** US-109: one drill. */
export default function Page() {
  return (
    <Suspense>
      <DrillScreen />
    </Suspense>
  );
}
