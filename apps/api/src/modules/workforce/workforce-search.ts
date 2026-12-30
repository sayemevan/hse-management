import { sql } from 'drizzle-orm';

import type { SearchSource } from '../../platform/search';
import { workforceMember } from './workforce.schema';

/** PLT-44 (O-322): people of the company, for holders of `workforce.view` only. */
export const workforceSearchSource: SearchSource = {
  type: 'workforce',
  table: workforceMember,
  id: workforceMember.id,
  companyId: workforceMember.companyId,
  searchKey: workforceMember.searchKey,
  updatedAt: workforceMember.updatedAt,
  projectId: null,
  code: workforceMember.employeeIdKey,
  visible: (viewer) =>
    viewer.company.has('workforce.view') ? sql`${workforceMember.archivedAt} is null` : null,
  select: () => ({
    name: workforceMember.fullName,
    altName: workforceMember.altName,
    employeeId: workforceMember.employeeId,
    employer: workforceMember.employer,
    status: workforceMember.status,
  }),
  toResult: (row) => ({
    title: {
      en: row.name as string,
      ar: (row.altName as string | null) ?? (row.name as string),
    },
    detail: row.employer as string,
    status: row.status as string,
    reference: (row.employeeId as string | null) ?? undefined,
    path: `/workforce/${String(row.id)}`,
  }),
};
