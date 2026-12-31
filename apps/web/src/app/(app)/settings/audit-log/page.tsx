import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { AuditLogScreen } from '@/modules/audit/audit-log-screen';
import { RequirePermission } from '@/modules/auth/require-permission';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auditLog'))('title') };
}

/** PLT-47 */
export default function AuditLogPage() {
  return (
    <RequirePermission permission="audit.view">
      <AuditLogScreen scope="company" />
    </RequirePermission>
  );
}
