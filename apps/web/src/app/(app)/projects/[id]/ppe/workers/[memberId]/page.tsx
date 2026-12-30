import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { PpeWorkerScreen } from '@/modules/ppe/ppe-worker-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('ppe.worker'))('title') };
}

/** US-093: one worker's PPE. */
export default function Page() {
  return (
    <Suspense>
      <PpeWorkerScreen />
    </Suspense>
  );
}
