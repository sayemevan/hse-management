import type { InspectionStatus, InspectionVerdict } from '@hse/shared';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';

import type { Principal } from '../../core/auth/principal';
import type { Database } from '../../database/client';
import type { PermissionResolver } from '../identity';
import { ProjectDirectory } from '../project';
import { inspection, inspectionFinding, inspectionTemplate } from './inspection.schema';

/** An inspection of another module's record (PLT-39). */
export interface SubjectInspection {
  id: string;
  projectId: string;
  number: number;
  status: InspectionStatus;
  templateId: string;
  templateNameEn: string | null;
  templateNameAr: string | null;
  verdict: InspectionVerdict | null;
  inspectorId: string;
  plannedBy: string | null;
  inspectedOn: string | null;
  startedAt: number | null;
  submittedAt: number | null;
  findingCount: number;
  cancelled: boolean;
}

export interface InspectionTemplateFacts {
  id: string;
  versionId: string | null;
  nameEn: string | null;
  nameAr: string | null;
  retired: boolean;
}

/** What other modules may know about inspections (notification links, T-41; subjects, PLT-39). */
export class InspectionDirectory {
  constructor(
    private readonly db: Database,
    private readonly resolver: PermissionResolver,
  ) {}

  /** US-082 FR-7: inspections the person has to carry out, by project. */
  openCountsFor(companyId: string, userId: string) {
    return this.db
      .select({ projectId: inspection.projectId, count: sql<number>`count(*)` })
      .from(inspection)
      .where(
        and(
          eq(inspection.companyId, companyId),
          eq(inspection.inspectorId, userId),
          inArray(inspection.status, ['draft', 'in_progress']),
          isNull(inspection.cancelledAt),
        ),
      )
      .groupBy(inspection.projectId)
      .all();
  }

  /** The inspection's project, if the principal may view the inspection now. */
  async viewableProject(principal: Principal, companyId: string, inspectionId: string): Promise<string | null> {
    const row = await this.db
      .select()
      .from(inspection)
      .where(and(eq(inspection.companyId, companyId), eq(inspection.id, inspectionId)))
      .get();
    if (!row) return null;
    const project = await new ProjectDirectory(this.db).get(companyId, row.projectId);
    if (!project) return null;
    return (await this.canView(principal, companyId, row)) ? project.id : null;
  }

  /** The visibility rule of PLT-32, for an inspection already read. */
  async canView(
    principal: Principal,
    companyId: string,
    row: Pick<SubjectInspection, 'projectId' | 'inspectorId' | 'plannedBy'>,
  ): Promise<boolean> {
    const granted = await this.resolver.projectPermissions(principal.userId, companyId, row.projectId);
    if (!granted.has('projects.view')) return false;
    return (
      granted.has('projects.inspections.view') ||
      row.inspectorId === principal.userId ||
      row.plannedBy === principal.userId
    );
  }

  /** Every inspection of one record, newest first; cancelled ones are marked. */
  async forSubject(companyId: string, module: string, subjectId: string): Promise<SubjectInspection[]> {
    const rows = await this.db
      .select({
        row: inspection,
        nameEn: inspectionTemplate.nameEn,
        nameAr: inspectionTemplate.nameAr,
        findings: sql<number>`(select count(*) from ${inspectionFinding} f where f.inspection_id = inspection.id)`,
      })
      .from(inspection)
      .innerJoin(inspectionTemplate, eq(inspectionTemplate.id, inspection.templateId))
      .where(
        and(
          eq(inspection.companyId, companyId),
          eq(inspection.subjectModule, module),
          eq(inspection.subjectId, subjectId),
        ),
      )
      .orderBy(desc(inspection.submittedAt), desc(inspection.createdAt))
      .all();
    return rows.map(({ row, nameEn, nameAr, findings }) => ({
      id: row.id,
      projectId: row.projectId,
      number: row.number,
      status: row.status,
      templateId: row.templateId,
      templateNameEn: nameEn,
      templateNameAr: nameAr,
      verdict: row.subjectVerdict,
      inspectorId: row.inspectorId,
      plannedBy: row.plannedBy,
      inspectedOn: row.inspectedOn,
      startedAt: row.startedAt?.getTime() ?? null,
      submittedAt: row.submittedAt?.getTime() ?? null,
      findingCount: findings,
      cancelled: row.cancelledAt !== null,
    }));
  }

  /** US-108: the day of the last approved inspection of each record that wasn't "unsafe". */
  async lastPassed(
    companyId: string,
    module: string,
    subjectIds: readonly string[],
  ): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (let start = 0; start < subjectIds.length; start += 80) {
      const rows = await this.db
        .select({
          subjectId: inspection.subjectId,
          on: sql<string | null>`max(${inspection.inspectedOn})`,
        })
        .from(inspection)
        .where(
          and(
            eq(inspection.companyId, companyId),
            eq(inspection.subjectModule, module),
            inArray(inspection.subjectId, subjectIds.slice(start, start + 80)),
            inArray(inspection.status, ['approved', 'closed']),
            inArray(inspection.subjectVerdict, ['safe', 'safe_with_findings']),
          ),
        )
        .groupBy(inspection.subjectId)
        .all();
      for (const row of rows) if (row.subjectId && row.on) found.set(row.subjectId, row.on);
    }
    return found;
  }

  async openFindings(inspectionId: string): Promise<number> {
    const row = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(inspectionFinding)
      .where(
        and(
          eq(inspectionFinding.inspectionId, inspectionId),
          inArray(inspectionFinding.status, ['open', 'action_raised']),
        ),
      )
      .get();
    return row?.n ?? 0;
  }

  /** Every template that was ever published, by id (retired ones included). */
  async templates(companyId: string): Promise<Map<string, InspectionTemplateFacts>> {
    const rows = await this.db
      .select()
      .from(inspectionTemplate)
      .where(and(eq(inspectionTemplate.companyId, companyId), isNotNull(inspectionTemplate.currentVersionId)))
      .orderBy(asc(inspectionTemplate.nameKeyEn))
      .all();
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          versionId: row.currentVersionId,
          nameEn: row.nameEn,
          nameAr: row.nameAr,
          retired: row.status === 'retired',
        },
      ]),
    );
  }
}
