import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RequirePermission } from '@/modules/auth/require-permission';
import { DocumentSettingsScreen } from '@/modules/documents/document-settings-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('documents.settings'))('title') };
}

/** US-076 (O-311): document categories. */
export default function Page() {
  return (
    <RequirePermission permission="documents.settings.manage">
      <Suspense>
        <DocumentSettingsScreen />
      </Suspense>
    </RequirePermission>
  );
}
