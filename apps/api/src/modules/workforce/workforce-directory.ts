import {
  type ComplianceSummaryDto,
  type MedicalStatusDto,
  normalizeSearchText,
  type WorkforceStatus,
} from '@hse/shared';
import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';

import type { Database } from '../../database/client';
import { complianceOf, medicalStatus } from './compliance';
import { WorkforceRepository } from './workforce.repository';
import { assignmentState } from './workforce-views';
import { workforceAssignment, workforceListItem, workforceMember } from './workforce.schema';

/** Sprint 14: a person as the toolbox talk register and the PPE issue picker show them. */
export interface WorkforcePersonFacts {
  id: string;
  fullName: string;
  altName: string | null;
  employeeId: string | null;
  employer: string;
  jobPositionId: string;
  jobPositionName: string | null;
  status: WorkforceStatus;
  archived: boolean;
  /** Assigned to the project on the date asked about. */
  assigned: boolean;
  medicalExpired: boolean;
}

export interface ResolvedWorkforceMember {
  id: string;
  fullName: string;
  altName: string | null;
  employeeId: string | null;
  jobPositionId: string;
  status: WorkforceStatus;
  archived: boolean;
}

export interface WorkforceAvailability {
  member: ResolvedWorkforceMember;
  /** The assignment in force on the project that day, if any. */
  assignmentId: string | null;
  medical: MedicalStatusDto;
  compliance: ComplianceSummaryDto;
  /** Later modules accept Active people only for operational work (O-78). */
  operational: boolean;
}

/**
 * What other modules may know about the workforce (T-47, T-35). Permits, toolbox talks and
 * inspections use this contract and never read the workforce tables.
 */
export class WorkforceDirectory {
  private readonly repo: WorkforceRepository;

  constructor(private readonly db: Database) {
    this.repo = new WorkforceRepository(db);
  }

  /** Sprint 14 (O-237, O-253): facts about people for one project and day. */
  async facts(
    companyId: string,
    projectId: string,
    memberIds: readonly string[],
    date: string,
  ): Promise<Map<string, WorkforcePersonFacts>> {
    const ids = [...new Set(memberIds)];
    if (ids.length === 0) return new Map();
    const [members, assignments, records] = await Promise.all([
      this.repo.findMembers(companyId, ids),
      this.repo.assignmentsOn(projectId, ids),
      this.repo.liveRecordsOf(ids),
    ]);
    const positionIds = [
      ...new Set([
        ...members.map((m) => m.jobPositionId),
        ...assignments.flatMap((a) => (a.jobPositionId ? [a.jobPositionId] : [])),
      ]),
    ];
    const positions =
      positionIds.length === 0
        ? []
        : await this.db
            .select({ id: workforceListItem.id, name: workforceListItem.name })
            .from(workforceListItem)
            .where(inArray(workforceListItem.id, positionIds))
            .all();
    const positionName = new Map(positions.map((p) => [p.id, p.name]));
    const result = new Map<string, WorkforcePersonFacts>();
    for (const member of members) {
      const current = assignments.find(
        (a) => a.workforceMemberId === member.id && assignmentState(a, date) === 'current',
      );
      const medical = medicalStatus(
        records.filter((r) => r.workforceMemberId === member.id),
        date,
      );
      const jobPositionId = current?.jobPositionId ?? member.jobPositionId;
      result.set(member.id, {
        id: member.id,
        fullName: member.fullName,
        altName: member.altName,
        employeeId: member.employeeId,
        employer: member.employer,
        jobPositionId,
        jobPositionName: positionName.get(jobPositionId) ?? null,
        status: member.status,
        archived: member.archivedAt !== null,
        assigned: current !== undefined,
        medicalExpired: medical.expiryState === 'expired',
      });
    }
    return result;
  }

  /** Sprint 14 (O-237): the people assigned to a project on a day, optionally filtered. */
  async crewOn(
    companyId: string,
    projectId: string,
    date: string,
    filter: { employer?: string; jobPositionId?: string } = {},
  ): Promise<string[]> {
    const rows = await this.db
      .select({
        id: workforceMember.id,
        employer: workforceMember.employer,
        memberPosition: workforceMember.jobPositionId,
        assignmentPosition: workforceAssignment.jobPositionId,
      })
      .from(workforceAssignment)
      .innerJoin(workforceMember, eq(workforceMember.id, workforceAssignment.workforceMemberId))
      .where(
        and(
          eq(workforceAssignment.companyId, companyId),
          eq(workforceAssignment.projectId, projectId),
          isNull(workforceAssignment.cancelledAt),
          lte(workforceAssignment.startDate, date),
          or(isNull(workforceAssignment.endDate), gte(workforceAssignment.endDate, date)),
          isNull(workforceMember.archivedAt),
        ),
      )
      .orderBy(asc(workforceMember.fullName))
      .all();
    const employer = filter.employer ? normalizeSearchText(filter.employer) : null;
    const ids = rows
      .filter((r) => !employer || normalizeSearchText(r.employer) === employer)
      .filter(
        (r) =>
          !filter.jobPositionId ||
          (r.assignmentPosition ?? r.memberPosition) === filter.jobPositionId,
      )
      .map((r) => r.id);
    return [...new Set(ids)];
  }

  /** Sprint 14: company workforce by name, employee ID or employer (pickers). */
  async search(companyId: string, query: string, limit = 20): Promise<string[]> {
    const pattern = `%${normalizeSearchText(query).replace(/[%_]/g, '')}%`;
    const rows = await this.db
      .select({ id: workforceMember.id })
      .from(workforceMember)
      .where(
        and(
          eq(workforceMember.companyId, companyId),
          isNull(workforceMember.archivedAt),
          sql`${workforceMember.searchKey} LIKE ${pattern}`,
        ),
      )
      .orderBy(asc(workforceMember.fullName))
      .limit(limit)
      .all();
    return rows.map((r) => r.id);
  }

  async resolve(
    companyId: string,
    memberIds: readonly string[],
  ): Promise<Map<string, ResolvedWorkforceMember>> {
    const rows = await this.repo.findMembers(companyId, [...new Set(memberIds)]);
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          fullName: row.fullName,
          altName: row.altName,
          employeeId: row.employeeId,
          jobPositionId: row.jobPositionId,
          status: row.status,
          archived: row.archivedAt !== null,
        },
      ]),
    );
  }

  /** Is this person available for work on this project on this day (calendar day `today`)? */
  async availability(
    companyId: string,
    memberId: string,
    projectId: string,
    today: string,
  ): Promise<WorkforceAvailability | null> {
    const member = (await this.resolve(companyId, [memberId])).get(memberId);
    if (!member) return null;
    const [assignments, records, contacts] = await Promise.all([
      this.repo.assignmentsOn(projectId, [memberId]),
      this.repo.liveRecordsOf([memberId]),
      this.repo.contactCounts([memberId]),
    ]);
    const current = assignments.find((row) => assignmentState(row, today) === 'current');
    const compliance = complianceOf(records, contacts.get(memberId) ?? 0, {
      today,
      personal: true,
      contacts: true,
    });
    const medical = medicalStatus(records, today);
    return {
      member,
      assignmentId: current?.id ?? null,
      medical,
      compliance,
      operational:
        member.status === 'active' &&
        !member.archived &&
        current !== undefined &&
        medical.fitness !== 'unfit' &&
        medical.expiryState !== 'expired',
    };
  }
}
