import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ReportRunsScreen } from '@/modules/reports/report-runs-screen';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('reports.runs'))('title') };
}

/** PLT-45: the person's own report files. */
export default function Page() {
  return (
    <Suspense>
      <ReportRunsScreen />
    </Suspense>
  );
}
