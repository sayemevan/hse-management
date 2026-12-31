import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { CompanyScreen } from '@/modules/platform/company-screen';
import { RequireSystemOwner } from '@/modules/platform/require-system-owner';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('platformCompanies'))('detailTitle') };
}

/** US-116, US-117 */
export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequireSystemOwner>
      <CompanyScreen id={id} />
    </RequireSystemOwner>
  );
}
