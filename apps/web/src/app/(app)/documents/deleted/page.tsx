import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RequirePermission } from '@/modules/auth/require-permission';
import { DeletedDocumentsScreen } from '@/modules/documents/deleted-documents-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('documents.deleted'))('title') };
}

/** US-112: deleted documents of both libraries. */
export default function Page() {
  return (
    <RequirePermission permission="documents.restore">
      <Suspense>
        <DeletedDocumentsScreen />
      </Suspense>
    </RequirePermission>
  );
}
