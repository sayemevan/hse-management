import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RequirePermission } from '@/modules/auth/require-permission';
import { OverviewScreen } from '@/modules/dashboard/overview-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('dashboard.overview'))('title') };
}

/** US-064: the projects overview. */
export default function Page() {
  return (
    <RequirePermission permission="dashboard.company.view">
      <Suspense>
        <OverviewScreen />
      </Suspense>
    </RequirePermission>
  );
}
