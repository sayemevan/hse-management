import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { MyPpeScreen } from '@/modules/ppe/my-ppe-screen';
import { CompanyOnly } from '@/modules/tenant/company-only';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('ppe.mine'))('title') };
}

/** US-094: My PPE. */
export default function Page() {
  return (
    <CompanyOnly>
      <Suspense>
        <MyPpeScreen />
      </Suspense>
    </CompanyOnly>
  );
}
