import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { CompaniesScreen } from '@/modules/platform/companies-screen';
import { RequireSystemOwner } from '@/modules/platform/require-system-owner';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('platformCompanies'))('title') };
}

/** US-117 */
export default function CompaniesPage() {
  return (
    <RequireSystemOwner>
      <CompaniesScreen />
    </RequireSystemOwner>
  );
}
