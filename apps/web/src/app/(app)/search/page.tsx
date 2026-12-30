import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { SearchScreen } from '@/modules/search/search-screen';
import { CompanyOnly } from '@/modules/tenant/company-only';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('search'))('title') };
}

/** US-079, US-080: search results. */
export default function Page() {
  return (
    <CompanyOnly>
      <Suspense>
        <SearchScreen />
      </Suspense>
    </CompanyOnly>
  );
}
