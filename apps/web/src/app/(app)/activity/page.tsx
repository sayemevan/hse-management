import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ActivityScreen } from '@/modules/activity/activity-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('activity'))('title') };
}

/** US-119: the activity center. The screen says so when there is nothing for this person. */
export default function Page() {
  return (
    <Suspense>
      <ActivityScreen />
    </Suspense>
  );
}
