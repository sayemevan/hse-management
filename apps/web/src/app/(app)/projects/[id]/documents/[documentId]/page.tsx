import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ProjectDocumentScreen } from '@/modules/documents/document-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('documents'))('recordTitle') };
}

/** US-077: one document of a project. */
export default function Page() {
  return (
    <Suspense>
      <ProjectDocumentScreen />
    </Suspense>
  );
}
