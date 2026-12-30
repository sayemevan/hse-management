import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ResponsesScreen } from '@/modules/emergency/responses-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('emergency.responses'))('title') };
}

/** US-110: response logs. */
export default function Page() {
  return (
    <Suspense>
      <ResponsesScreen />
    </Suspense>
  );
}
