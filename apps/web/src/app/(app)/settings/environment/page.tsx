import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RequirePermission } from '@/modules/auth/require-permission';
import { EnvironmentSettingsScreen } from '@/modules/environment/environment-settings-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('environment.settings'))('title') };
}

/** O-292: waste types. */
export default function Page() {
  return (
    <RequirePermission permission="environment.settings.manage">
      <Suspense>
        <EnvironmentSettingsScreen />
      </Suspense>
    </RequirePermission>
  );
}
