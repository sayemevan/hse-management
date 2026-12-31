import { type SQL, sql } from 'drizzle-orm';

import { type CalendarSource, stateAfter } from '../../platform/calendar';
import { acrossProjects, inJson } from '../../platform/search';
import { countedKinds } from './workforce.repository';
import { workforceMember, workforceRecord } from './workforce.schema';

/** The records that can run out: present ones of people who work here. */
export function runningRecords(): SQL {
  return sql`(${workforceMember.archivedAt} is null
    and ${workforceMember.status} not in ('inactive', 'terminated')
    and ${workforceRecord.voidedAt} is null and ${workforceRecord.replacedAt} is null
    and (${workforceRecord.kind} <> 'medical' or not exists (
      select 1 from workforce_record later
      where later.workforce_member_id = ${workforceMember.id} and later.kind = 'medical'
        and later.voided_at is null and later.issued_on > ${workforceRecord.issuedOn})))`;
}

/** The kinds a reader sees expire: a medical check only with `workforce.personal.view` (O-339). */
export function expiringKinds(personal: boolean): string[] {
  return countedKinds(personal).filter((kind) => personal || kind !== 'medical');
}

const projectColumn = sql.raw('a.project_id');

/** US-118: training, certificates and, for readers of personal data, medical checks and papers. */
export const workforceCalendarSource: CalendarSource = {
  kind: 'worker_record',
  rows: (input) => {
    const { viewer, ownMemberId } = input;
    if (input.mine && !ownMemberId) return null;
    const allowed = acrossProjects(viewer, projectColumn, (granted) =>
      granted.has('projects.workforce.view'),
    );
    /** The reader's projects this person works on today. */
    const working = sql`from workforce_assignment a
      where a.workforce_member_id = ${workforceMember.id} and a.cancelled_at is null
        and a.start_date <= ${input.today} and (a.end_date is null or a.end_date >= ${input.today})
        and ${inJson(projectColumn, input.projectIds)} and ${allowed ?? sql`0`}`;
    const everyone = viewer.company.has('workforce.view');
    const own = ownMemberId ? sql`${workforceMember.id} = ${ownMemberId}` : sql`0`;
    const reachable = sql`exists (select 1 ${working})`;
    const kinds = JSON.stringify(expiringKinds(viewer.company.has('workforce.personal.view')));
    return {
      from: sql`${workforceRecord} inner join ${workforceMember} on ${workforceMember.id} = ${workforceRecord.workforceMemberId}`,
      where: [
        sql`${workforceRecord.companyId} = ${viewer.companyId}`,
        runningRecords(),
        input.oneProject ? reachable : everyone ? undefined : sql`(${reachable} or ${own})`,
        // O-85: a person reads all of their own record.
        sql`(${workforceRecord.kind} in (select value from json_each(${kinds})) or ${own})`,
        input.mine ? own : undefined,
      ],
      on: { day: sql`${workforceRecord.expiresOn}` },
      id: sql`${workforceRecord.id}`,
      projectId: sql`(select a.project_id ${working} order by a.start_date desc limit 1)`,
      order: sql`${workforceMember.fullName}`,
      select: {
        memberId: sql`${workforceMember.id}`,
        name: sql`${workforceMember.fullName}`,
        altName: sql`${workforceMember.altName}`,
        kind: sql`${workforceRecord.kind}`,
        type: sql`${workforceRecord.type}`,
        recordName: sql`${workforceRecord.name}`,
      },
      read: (row) => {
        const mine = row.memberId === ownMemberId;
        const state = stateAfter(row.date, input.today, 'expired');
        // US-065 FR-4: a name only for readers who may open the profile.
        if (!everyone && !mine)
          return {
            reference: null,
            title: null,
            state,
            path: 'workforce?attention=true',
          };
        const medical = row.kind === 'medical';
        return {
          reference: null,
          title: {
            en: String(row.name),
            ar: (row.altName as string | null) ?? String(row.name),
          },
          record: {
            kind: String(row.kind),
            type: medical ? null : (row.type as string | null),
            name: medical ? null : (row.recordName as string | null),
          },
          state,
          path: everyone ? `/workforce/${String(row.memberId)}` : '/me/workforce',
        };
      },
    };
  },
};
