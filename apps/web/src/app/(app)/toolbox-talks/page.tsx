import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { MyToolboxTalksScreen } from '@/modules/toolbox-talks/my-toolbox-talks-screen';
import { CompanyOnly } from '@/modules/tenant/company-only';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('toolboxTalks.mine'))('title') };
}

/** PLT-37: My toolbox talks. */
export default function Page() {
  return (
    <CompanyOnly>
      <Suspense>
        <MyToolboxTalksScreen />
      </Suspense>
    </CompanyOnly>
  );
}
