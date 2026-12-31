/**
 * Risk assessment module — public contract (Sprint 12: PLT-35, US-059 – US-063; D-65, D-66).
 *
 * Purpose: JSA, JHA and general risk assessments of a project (T-94): steps → hazards →
 * controls, rated on the company risk matrix, submitted, approved by someone other than their
 * authors, read-only once approved, changed only through revisions (T-95) that keep the number.
 * Dependencies: identity (permissions, audiences, names), project (projects, places, record
 * numbers, the project guard), risk (`RiskMatrixDirectory`), action (`ActionEngine`,
 * `ActionDirectory`, the source registry), workforce (`WorkforceDirectory`), company (time
 * zones for the daily job), subscription (storage), platform/audit-log, activity,
 * notification, reminders, file-storage, comment.
 * Other modules use `RiskAssessmentDirectory` and `registerRiskAssessmentUsage` (permits,
 * Sprint 13) and never read the assessment tables.
 */
import { riskAssessmentListExport } from "./risk-assessment-list-export";
import { and, eq, or } from "drizzle-orm";

import { registerActionSource } from "../action";
import { PermissionResolver } from "../identity";
import { ProjectDirectory, registerPlaceUsage } from "../project";
import {
  riskAssessment,
  riskAssessmentControl,
  riskAssessmentMember,
} from "./risk-assessment.schema";
import {
  mayView,
  riskAssessmentAccess,
  RiskAssessmentService,
} from "./risk-assessment.service";
import { RiskAssessmentContext } from "./risk-assessment-context";
import { controlLabel } from "./risk-assessment-workflow";
import { registerDashboardSource } from "../../platform/dashboard";
import { registerReport } from "../../platform/reporting";
import { riskAssessmentRegisterReport } from "./risk-assessment-list-report";
import { registerCalendarSource } from "../../platform/calendar";
import { registerSearchSource } from "../../platform/search";
import { riskAssessmentCalendarSource } from "./risk-assessment-calendar";
import { riskAssessmentSearchSource } from "./risk-assessment-search";
import { riskAssessmentDashboardSource } from "./risk-assessment-dashboard";

// PLT-44: one source of global search.
registerSearchSource(riskAssessmentSearchSource);
// US-118: its entries in the calendar.
registerCalendarSource(riskAssessmentCalendarSource);
// PLT-46: its figures on the dashboards.
registerDashboardSource(riskAssessmentDashboardSource);
// US-070: its list as an Excel file.
registerReport(riskAssessmentListExport);
// The reports about many records.
registerReport(riskAssessmentRegisterReport);

// T-39: a place used by any revision (cancelled included) can't be deleted.
registerPlaceUsage({
  module: "risk_assessment",
  async countRecordsUsing(db, placeId) {
    const rows = await db
      .select({ id: riskAssessment.id })
      .from(riskAssessment)
      .where(
        or(
          eq(riskAssessment.areaId, placeId),
          eq(riskAssessment.locationId, placeId),
          eq(riskAssessment.workZoneId, placeId),
        ),
      )
      .limit(1)
      .all();
    return rows.length;
  },
});

async function controlRevision(
  db: Parameters<
    Parameters<typeof registerPlaceUsage>[0]["countRecordsUsing"]
  >[0],
  companyId: string | null,
  controlId: string,
) {
  return db
    .select({ control: riskAssessmentControl, parent: riskAssessment })
    .from(riskAssessmentControl)
    .innerJoin(
      riskAssessment,
      eq(riskAssessment.id, riskAssessmentControl.assessmentId),
    )
    .where(
      and(
        eq(riskAssessmentControl.id, controlId),
        companyId ? eq(riskAssessmentControl.companyId, companyId) : undefined,
      ),
    )
    .get();
}

// T-102: actions raised from additional controls link back to the control and its revision.
registerActionSource({
  module: "risk_assessment",
  async describe(db, companyId, controlId) {
    const found = await controlRevision(db, companyId, controlId);
    if (!found) return null;
    const project = await new ProjectDirectory(db).get(
      companyId,
      found.parent.projectId,
    );
    if (!project) return null;
    const service = new RiskAssessmentService(
      new RiskAssessmentContext({
        db,
        meta: {
          requestId: "risk-assessment-source",
          ipAddress: null,
          userAgent: null,
        },
        clock: Date.now,
        resolver: new PermissionResolver(db),
      }),
    );
    const rows = await service.worksheetRows(found.parent.id);
    return {
      label: controlLabel(project.code, found.parent, rows, controlId),
      href: `/projects/${project.id}/risk-assessments/${found.parent.id}#control-${controlId}`,
      projectId: project.id,
    };
  },
  // T-101: the action of a control is visible to whoever may see the revision.
  async canView(db, principal, controlId) {
    const found = await controlRevision(db, null, controlId);
    if (!found) return false;
    const granted = await new PermissionResolver(db).projectPermissions(
      principal.userId,
      found.parent.companyId,
      found.parent.projectId,
    );
    const team = await db
      .select({ userId: riskAssessmentMember.userId })
      .from(riskAssessmentMember)
      .where(eq(riskAssessmentMember.assessmentId, found.parent.id))
      .all();
    return mayView(
      riskAssessmentAccess(
        principal.userId,
        granted,
        found.parent,
        team.flatMap((m) => (m.userId ? [m.userId] : [])),
        false,
      ),
      found.parent,
    );
  },
});

export { riskAssessmentReviewDueJob } from "./review-due.job";
export {
  type RiskAssessmentDescription,
  RiskAssessmentDirectory,
} from "./risk-assessment-directory";
export {
  projectRiskAssessmentRoutes,
  riskAssessmentMeRoutes,
  riskAssessmentSettingsRoutes,
} from "./risk-assessment.routes";
export { riskAssessment } from "./risk-assessment.schema";
export {
  registerRiskAssessmentUsage,
  type RiskAssessmentUsage,
} from "./risk-assessment-usage";
