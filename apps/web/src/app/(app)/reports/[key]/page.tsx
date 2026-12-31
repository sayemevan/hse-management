import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { ReportScreen } from '@/modules/reports/report-screen';
import { CompanyOnly } from '@/modules/tenant/company-only';

interface Props {
  params: Promise<{ key: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key } = await params;
  const t = await getTranslations('reports');
  const id = `names.${key.replace('.', '_')}` as 'names.inspections_summary';
  return { title: t.has(id) ? t(id) : t('page.title') };
}

/** US-066 – US-068, US-113, US-114: one report, on the page and as a file. */
export default async function Page({ params }: Props) {
  const { key } = await params;
  return (
    <CompanyOnly>
      <Suspense>
        <ReportScreen key={key} reportKey={key} />
      </Suspense>
    </CompanyOnly>
  );
}
