import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ToolboxTalkScreen } from '@/modules/toolbox-talks/toolbox-talk-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('toolboxTalks.page'))('title') };
}

/** US-086 – US-090: one toolbox talk. */
export default function Page() {
  return (
    <Suspense>
      <ToolboxTalkScreen />
    </Suspense>
  );
}
