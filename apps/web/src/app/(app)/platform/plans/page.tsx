import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { PlansScreen } from '@/modules/platform/plans-screen';
import { RequireSystemOwner } from '@/modules/platform/require-system-owner';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('platformPlans'))('title') };
}

/** US-085 */
export default function PlansPage() {
  return (
    <RequireSystemOwner>
      <PlansScreen />
    </RequireSystemOwner>
  );
}
