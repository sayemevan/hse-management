import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ProjectDashboardScreen } from '@/modules/dashboard/project-dashboard-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('dashboard'))('projectTitle') };
}

/** US-065: the Dashboard tab. */
export default function ProjectPage() {
  return (
    <Suspense>
      <ProjectDashboardScreen />
    </Suspense>
  );
}
