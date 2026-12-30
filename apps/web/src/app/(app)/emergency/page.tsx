import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { EmergencyOfflineScreen } from '@/modules/emergency/emergency-offline-screen';
import { CompanyOnly } from '@/modules/tenant/company-only';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('emergency.offline'))('title') };
}

/** T-149: emergency information, also without a connection. */
export default function Page() {
  return (
    <CompanyOnly>
      <Suspense>
        <EmergencyOfflineScreen />
      </Suspense>
    </CompanyOnly>
  );
}
