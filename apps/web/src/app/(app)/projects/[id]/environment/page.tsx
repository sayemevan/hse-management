import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { EnvironmentScreen } from '@/modules/environment/environment-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('environment.overview'))('title') };
}

/** US-105: the project's Environment tab. */
export default function Page() {
  return (
    <Suspense>
      <EnvironmentScreen />
    </Suspense>
  );
}
