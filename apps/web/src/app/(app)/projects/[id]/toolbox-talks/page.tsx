import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ProjectToolboxTalksScreen } from '@/modules/toolbox-talks/project-toolbox-talks-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('toolboxTalks.register'))('title') };
}

/** PLT-37: the project's Toolbox talks tab. */
export default function Page() {
  return (
    <Suspense>
      <ProjectToolboxTalksScreen />
    </Suspense>
  );
}
