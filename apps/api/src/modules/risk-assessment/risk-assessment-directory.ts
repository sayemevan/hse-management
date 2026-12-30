import { type RiskBandKey, riskAssessmentReference } from "@hse/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";

import type { Principal } from "../../core/auth/principal";
import { searchCondition } from "../../platform/search";
import type { Database } from "../../database/client";
import { PermissionResolver } from "../identity";
import { ProjectDirectory } from "../project";
import {
  riskAssessment,
  riskAssessmentMember,
  type RiskAssessmentRow,
} from "./risk-assessment.schema";
import { mayView, riskAssessmentAccess } from "./risk-assessment.service";

export interface RiskAssessmentDescription {
  id: string;
  seriesId: string;
  projectId: string;
  reference: string;
  title: string;
  status: RiskAssessmentRow["status"];
  highestResidual: RiskBandKey | null;
  reviewDueOn: string | null;
  retired: boolean;
}

/**
 * What other modules may know about risk assessments (T-100): the permit engine (Sprint 13)
 * links approved revisions and checks they are usable. It never reads the assessment tables.
 */
export class RiskAssessmentDirectory {
  constructor(
    private readonly db: Database,
    private readonly resolver: PermissionResolver = new PermissionResolver(db),
  ) {}

  private async describeRows(
    companyId: string,
    rows: readonly RiskAssessmentRow[],
  ): Promise<RiskAssessmentDescription[]> {
    const projects = await new ProjectDirectory(this.db).getMany(companyId, [
      ...new Set(rows.map((r) => r.projectId)),
    ]);
    return rows.flatMap((row) => {
      const project = projects.get(row.projectId);
      if (!project) return [];
      return [
        {
          id: row.id,
          seriesId: row.seriesId,
          projectId: row.projectId,
          reference: riskAssessmentReference(
            project.code,
            row.number,
            row.revision,
          ),
          title: row.title,
          status: row.status,
          highestResidual: row.highestResidual,
          reviewDueOn: row.reviewDueOn,
          retired: row.retiredAt !== null,
        },
      ];
    });
  }

  async describe(
    companyId: string,
    revisionId: string,
  ): Promise<RiskAssessmentDescription | null> {
    const row = await this.db
      .select()
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.companyId, companyId),
          eq(riskAssessment.id, revisionId),
        ),
      )
      .get();
    if (!row) return null;
    return (await this.describeRows(companyId, [row]))[0] ?? null;
  }

  /** Assessments with an approved revision in force (O-310: the Documents tab links to them). */
  async countApproved(companyId: string, projectId: string): Promise<number> {
    const row = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.companyId, companyId),
          eq(riskAssessment.projectId, projectId),
          eq(riskAssessment.status, "approved"),
          isNull(riskAssessment.retiredAt),
          isNull(riskAssessment.cancelledAt),
        ),
      )
      .get();
    return row?.n ?? 0;
  }

  /** The approved revision in force of an assessment, if any. */
  async currentApproved(
    companyId: string,
    projectId: string,
    seriesId: string,
  ): Promise<RiskAssessmentDescription | null> {
    const row = await this.db
      .select()
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.companyId, companyId),
          eq(riskAssessment.projectId, projectId),
          eq(riskAssessment.seriesId, seriesId),
          eq(riskAssessment.status, "approved"),
        ),
      )
      .get();
    if (!row) return null;
    return (await this.describeRows(companyId, [row]))[0] ?? null;
  }

  async listApprovedForProject(
    companyId: string,
    projectId: string,
    options: { query?: string; limit?: number } = {},
  ): Promise<RiskAssessmentDescription[]> {
    const rows = await this.db
      .select()
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.companyId, companyId),
          eq(riskAssessment.projectId, projectId),
          eq(riskAssessment.status, "approved"),
          isNull(riskAssessment.retiredAt),
          searchCondition(riskAssessment.searchKey, options.query),
        ),
      )
      .orderBy(desc(riskAssessment.number))
      .limit(options.limit ?? 50)
      .all();
    return this.describeRows(companyId, rows);
  }

  /** T-100, O-193: Approved, not retired and not past its review date. */
  async isUsable(
    companyId: string,
    revisionId: string,
    today: string,
  ): Promise<boolean> {
    const found = await this.describe(companyId, revisionId);
    return (
      found !== null &&
      found.status === "approved" &&
      !found.retired &&
      (found.reviewDueOn === null || found.reviewDueOn >= today)
    );
  }

  /** The revision's project, if the principal may see it now (notification links, T-41). */
  async viewableProject(
    principal: Principal,
    companyId: string,
    revisionId: string,
  ): Promise<string | null> {
    const row = await this.db
      .select()
      .from(riskAssessment)
      .where(
        and(
          eq(riskAssessment.companyId, companyId),
          eq(riskAssessment.id, revisionId),
        ),
      )
      .get();
    if (!row) return null;
    const granted = await this.resolver.projectPermissions(
      principal.userId,
      companyId,
      row.projectId,
    );
    if (!granted.has("projects.view")) return null;
    const team = await this.db
      .select({ userId: riskAssessmentMember.userId })
      .from(riskAssessmentMember)
      .where(eq(riskAssessmentMember.assessmentId, row.id))
      .all();
    const access = riskAssessmentAccess(
      principal.userId,
      granted,
      row,
      team.flatMap((m) => (m.userId ? [m.userId] : [])),
      false,
    );
    return mayView(access, row) ? row.projectId : null;
  }
}
