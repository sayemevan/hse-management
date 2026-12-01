import { and, eq, inArray, isNull } from "drizzle-orm";

import type { Database } from "../../database/client";
import type { Statement } from "../../database/unit-of-work";
import { PermissionResolver } from "../identity";
import { ProjectDirectory } from "../project";
import { PermitContext } from "./permit-context";
import { permit, permitRiskAssessment, permitTemplate } from "./permit.schema";
import { PermitService } from "./permit.service";

/**
 * T-110: when a linked risk assessment revision is superseded or retired, open permits (Draft,
 * Pending, Approved) are flagged for a new link and their requester and person in charge are told;
 * Active permits keep running on the revision they were approved against, and their person in
 * charge and `.control` holders are told. Runs inside the risk assessment's batch.
 */
export async function riskAssessmentChanged(
  db: Database,
  revisionId: string,
): Promise<Statement[]> {
  const rows = await db
    .select({ row: permit, template: permitTemplate })
    .from(permitRiskAssessment)
    .innerJoin(permit, eq(permit.id, permitRiskAssessment.permitId))
    .innerJoin(permitTemplate, eq(permitTemplate.id, permit.templateId))
    .where(
      and(
        eq(permitRiskAssessment.revisionId, revisionId),
        inArray(permit.status, ["draft", "pending", "approved", "active"]),
        isNull(permit.cancelledAt),
        isNull(permit.rejectedAt),
      ),
    )
    .all();
  if (rows.length === 0) return [];
  const clock = Date.now;
  const resolver = new PermissionResolver(db, clock);
  const ctx = new PermitContext({
    db,
    meta: {
      requestId: "permit-risk-assessment-usage",
      ipAddress: null,
      userAgent: null,
    },
    clock,
    resolver,
  });
  const service = new PermitService(ctx);
  const statements: Statement[] = [];
  for (const { row, template } of rows) {
    const facts = await new ProjectDirectory(db).get(
      row.companyId,
      row.projectId,
    );
    if (!facts) continue;
    const project = { id: facts.id, code: facts.code, status: facts.status };
    const active = row.status === "active";
    const naming = { row, project, template };
    if (!active)
      statements.push(
        db
          .update(permit)
          .set({ riskAssessmentAttention: true })
          .where(eq(permit.id, row.id)),
      );
    statements.push(
      ...ctx.record(null, naming, {
        audit: "permit.risk_assessment_attention",
        activity: "permit.risk_assessment_attention",
        newValue: { revisionId, active },
      }),
      ...(await ctx.notify(
        "permit.risk_assessment_changed",
        naming,
        null,
        active
          ? [
              ...(row.personInChargeId ? [row.personInChargeId] : []),
              ...(await ctx.audience.projectPermissionHolders(
                row.companyId,
                row.projectId,
                "projects.permits.control",
                resolver,
              )),
            ]
          : [
              row.requesterId,
              ...(row.personInChargeId ? [row.personInChargeId] : []),
            ],
        service.canSee(row),
      )),
    );
  }
  return statements;
}
