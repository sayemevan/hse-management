import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ProjectPpeScreen } from '@/modules/ppe/project-ppe-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('ppe.project'))('title') };
}

/** PLT-38: the project's PPE tab. */
export default function Page() {
  return (
    <Suspense>
      <ProjectPpeScreen />
    </Suspense>
  );
}
