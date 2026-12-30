/**
 * Permit module — public contract (Sprint 13: PLT-36, US-047 – US-052; D-68, D-69).
 *
 * Purpose: the Permit to Work engine (T-103): company permit templates with immutable published
 * versions (T-104), project permits pinned to one version, the D-12 workflow as data with
 * approvals as records (T-105, T-106), expiry that is never shown late (T-107), links to
 * approved risk assessments (T-110), one access rule (T-111), actions from permits (T-113).
 * Dependencies: identity (permissions, audiences, names), project (projects, places, record
 * numbers, the project guard), risk-assessment (`RiskAssessmentDirectory`, usage hooks), action
 * (`ActionEngine`, `ActionDirectory`, the source registry), workforce (`WorkforceDirectory`),
 * subscription (storage), platform/audit-log, activity, notification, reminders, file-storage,
 * comment.
 * Other modules use `PermitDirectory` and never read the permit tables.
 */
import { and, eq, or } from "drizzle-orm";

import { registerActionSource } from "../action";
import { PermissionResolver } from "../identity";
import { ProjectDirectory, registerPlaceUsage } from "../project";
import { registerRiskAssessmentUsage } from "../risk-assessment";
import { permit, permitTemplate } from "./permit.schema";
import { mayViewPermit, permitAccess } from "./permit.service";
import { riskAssessmentChanged } from "./permit-usage";
import { registerSearchSource } from "../../platform/search";
import { permitSearchSource } from "./permit-search";

// PLT-44: one source of global search.
registerSearchSource(permitSearchSource);

// T-39: a place used by any permit (cancelled included) can't be deleted.
registerPlaceUsage({
  module: "permit",
  async countRecordsUsing(db, placeId) {
    const rows = await db
      .select({ id: permit.id })
      .from(permit)
      .where(
        or(
          eq(permit.areaId, placeId),
          eq(permit.locationId, placeId),
          eq(permit.workZoneId, placeId),
        ),
      )
      .limit(1)
      .all();
    return rows.length;
  },
});

// T-113: actions raised from a permit link back to it.
registerActionSource({
  module: "permit",
  async describe(db, companyId, permitId) {
    const found = await db
      .select({ row: permit, template: permitTemplate })
      .from(permit)
      .innerJoin(permitTemplate, eq(permitTemplate.id, permit.templateId))
      .where(and(eq(permit.companyId, companyId), eq(permit.id, permitId)))
      .get();
    if (!found) return null;
    const project = await new ProjectDirectory(db).get(
      companyId,
      found.row.projectId,
    );
    if (!project) return null;
    return {
      label: `${project.code}-PTW-${String(found.row.number).padStart(4, "0")} · ${found.template.nameEn}`,
      href: `/projects/${project.id}/permits/${found.row.id}`,
      projectId: project.id,
    };
  },
  // T-111: an action of a permit is visible to whoever may see the permit.
  async canView(db, principal, permitId) {
    const row = await db
      .select()
      .from(permit)
      .where(eq(permit.id, permitId))
      .get();
    if (!row) return false;
    const granted = await new PermissionResolver(db).projectPermissions(
      principal.userId,
      row.companyId,
      row.projectId,
    );
    return mayViewPermit(
      permitAccess(principal.userId, granted, row, false),
      row,
    );
  },
});

// T-110: react when a linked risk assessment revision is superseded or retired.
registerRiskAssessmentUsage({
  module: "permit",
  onSuperseded: ({ db, revisionId }) => riskAssessmentChanged(db, revisionId),
  onRetired: ({ db, revisionId }) => riskAssessmentChanged(db, revisionId),
});

export { permitExpiryJob } from "./expiry.job";
export { PermitDirectory } from "./permit-directory";
export {
  permitMeRoutes,
  permitSettingsRoutes,
  projectPermitRoutes,
} from "./permit.routes";
export { permit } from "./permit.schema";
