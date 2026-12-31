import { and, asc, eq, sql } from 'drizzle-orm';

import { countIf } from '../../database/count-if';
import {
  type DashboardInput,
  type DashboardSource,
  figuresRow,
  seenRows,
  upcomingDays,
  WAITING_LIMIT,
} from '../../platform/dashboard';
import { expiringKinds, runningRecords } from './workforce-calendar';
import { attentionCondition, currentAssignment } from './workforce.repository';
import { workforceAssignment, workforceMember, workforceRecord } from './workforce.schema';

const VIEW = 'projects.workforce.view';

/** What this reader's compliance summary counts, as `loadWorkforceAccess` has it. */
const scopeOf = ({ viewer, today }: DashboardInput) => ({
  today,
  personal: viewer.company.has('workforce.personal.view'),
  contacts: viewer.company.has('workforce.contacts.view'),
});

/** PLT-46: the people on the projects today, as the project's list shows them. */
export const workforceDashboardSource: DashboardSource = {
  module: 'workforce',
  permission: VIEW,
  figures: (input) => {
    const seen = seenRows(input, workforceAssignment.projectId, VIEW);
    if (!seen) return null;
    return {
      statement: input.db
        .select({
          projectId: workforceAssignment.projectId,
          workforce_attention: countIf(attentionCondition(scopeOf(input))).as('attention'),
        })
        .from(workforceAssignment)
        .innerJoin(workforceMember, eq(workforceMember.id, workforceAssignment.workforceMemberId))
        .where(
          and(
            eq(workforceAssignment.companyId, input.viewer.companyId),
            currentAssignment(input.today),
            seen,
          ),
        )
        .groupBy(workforceAssignment.projectId),
      read: (rows) => rows.map((row) => figuresRow(row, ['workforce_attention'])),
    };
  },
  upcoming: (input) => {
    const seen = seenRows(input, workforceAssignment.projectId, VIEW);
    if (!seen) return [];
    const { first, last } = upcomingDays(input);
    const { personal } = scopeOf(input);
    // US-065 FR-4: a name only for readers who may open the profile. O-339: a medical check only
    // for readers of personal data.
    const named = input.viewer.company.has('workforce.view');
    const kinds = expiringKinds(personal);
    return [
      {
        statement: input.db
          .select({
            id: workforceRecord.id,
            memberId: sql<string>`${workforceMember.id}`.as('member_id'),
            name: workforceMember.fullName,
            altName: workforceMember.altName,
            kind: workforceRecord.kind,
            type: workforceRecord.type,
            recordName: workforceRecord.name,
            expiresOn: workforceRecord.expiresOn,
          })
          .from(workforceAssignment)
          .innerJoin(workforceMember, eq(workforceMember.id, workforceAssignment.workforceMemberId))
          .innerJoin(workforceRecord, eq(workforceRecord.workforceMemberId, workforceMember.id))
          .where(
            and(
              eq(workforceAssignment.companyId, input.viewer.companyId),
              currentAssignment(input.today),
              seen,
              // The same records as in the calendar (US-118).
              runningRecords(),
              sql`${workforceRecord.kind} in (select value from json_each(${JSON.stringify(kinds)}))`,
              sql`${workforceRecord.expiresOn} between ${first} and ${last}`,
            ),
          )
          .orderBy(asc(workforceRecord.expiresOn), asc(workforceMember.fullName))
          .limit(WAITING_LIMIT),
        read: (rows) =>
          rows.map((row) => ({
            kind: 'worker_record',
            id: String(row.id),
            date: String(row.expiresOn),
            at: null,
            reference: null,
            title: named
              ? {
                  en: String(row.name),
                  ar: (row.altName as string | null) ?? String(row.name),
                }
              : null,
            record: named
              ? {
                  kind: String(row.kind),
                  type: row.type as string | null,
                  name: row.recordName as string | null,
                }
              : null,
            path: named ? `/workforce/${String(row.memberId)}` : 'workforce?attention=true',
          })),
      },
    ];
  },
};
