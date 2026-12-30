import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ProjectDocumentsScreen } from '@/modules/documents/library-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('documents'))('title') };
}

/** PLT-43: the project's documents. */
export default function Page() {
  return (
    <Suspense>
      <ProjectDocumentsScreen />
    </Suspense>
  );
}
