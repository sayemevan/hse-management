import type { AuditEntryDetailDto, AuditLogPageDto } from '@hse/shared';

import { authorizedRequest } from '@/modules/auth/auth-session';

export type AuditScope = 'company' | 'platform';
const BASE: Record<AuditScope, string> = {
  company: '/audit-log',
  platform: '/platform/audit-log',
};

/** PLT-47: reading only. */
export const auditService = {
  async page(scope: AuditScope, query: Readonly<Record<string, string>>): Promise<AuditLogPageDto> {
    const params = new URLSearchParams(query).toString();
    return (await authorizedRequest<AuditLogPageDto>(`${BASE[scope]}${params ? `?${params}` : ''}`))
      .data;
  },

  async entry(scope: AuditScope, id: string): Promise<AuditEntryDetailDto> {
    return (
      await authorizedRequest<AuditEntryDetailDto>(`${BASE[scope]}/${encodeURIComponent(id)}`)
    ).data;
  },
};
