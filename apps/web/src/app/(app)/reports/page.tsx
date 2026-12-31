import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { ReportsScreen } from '@/modules/reports/reports-screen';
import { CompanyOnly } from '@/modules/tenant/company-only';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('reports.page'))('title') };
}

/** PLT-45: the reports about many records. */
export default function Page() {
  return (
    <CompanyOnly>
      <ReportsScreen />
    </CompanyOnly>
  );
}
