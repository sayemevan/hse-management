import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RequirePermission } from '@/modules/auth/require-permission';
import { CompanyDocumentScreen } from '@/modules/documents/document-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('documents'))('recordTitle') };
}

/** US-077: one document of the company library. */
export default function Page() {
  return (
    <RequirePermission permission={['documents.view', 'documents.manage']}>
      <Suspense>
        <CompanyDocumentScreen />
      </Suspense>
    </RequirePermission>
  );
}
