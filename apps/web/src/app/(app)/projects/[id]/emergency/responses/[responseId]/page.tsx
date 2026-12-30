import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ResponseScreen } from '@/modules/emergency/response-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('emergency.responses'))('recordTitle') };
}

/** US-110: one response log. */
export default function Page() {
  return (
    <Suspense>
      <ResponseScreen />
    </Suspense>
  );
}
