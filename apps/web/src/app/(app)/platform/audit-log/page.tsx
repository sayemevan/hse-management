import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { AuditLogScreen } from '@/modules/audit/audit-log-screen';
import { RequireSystemOwner } from '@/modules/platform/require-system-owner';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auditLog'))('title') };
}

/** PLT-47 */
export default function PlatformAuditLogPage() {
  return (
    <RequireSystemOwner>
      <AuditLogScreen scope="platform" />
    </RequireSystemOwner>
  );
}
