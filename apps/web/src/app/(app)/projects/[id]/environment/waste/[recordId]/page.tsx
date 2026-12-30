import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { WasteRecordScreen } from '@/modules/environment/waste-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('environment.waste'))('recordTitle') };
}

/** US-103: one waste record. */
export default function Page() {
  return (
    <Suspense>
      <WasteRecordScreen />
    </Suspense>
  );
}
