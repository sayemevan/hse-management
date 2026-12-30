import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { WasteListScreen } from '@/modules/environment/waste-list-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('environment.waste'))('title') };
}

/** US-103: the waste register. */
export default function Page() {
  return (
    <Suspense>
      <WasteListScreen />
    </Suspense>
  );
}
