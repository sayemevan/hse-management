import { riskAssessmentReference } from "@hse/shared";
import { sql } from "drizzle-orm";

import { acrossProjects, type SearchSource } from "../../platform/search";
import { riskAssessment } from "./risk-assessment.schema";
import {
  currentRiskAssessment,
  riskAssessmentVisibility,
} from "./risk-assessment.service";

/** PLT-44: the current revision of each assessment (T-101); a number finds an ended one too. */
export const riskAssessmentSearchSource: SearchSource = {
  type: "risk_assessment",
  table: riskAssessment,
  id: riskAssessment.id,
  companyId: riskAssessment.companyId,
  searchKey: riskAssessment.searchKey,
  updatedAt: riskAssessment.updatedAt,
  projectId: riskAssessment.projectId,
  number: riskAssessment.number,
  status: riskAssessment.status,
  date: { column: riskAssessment.approvedAt, kind: "instant" },
  person: riskAssessment.ownerId,
  visible: (viewer) =>
    acrossProjects(
      viewer,
      riskAssessment.projectId,
      (granted) => riskAssessmentVisibility(viewer.userId, granted) ?? true,
    ),
  current: currentRiskAssessment(),
  // All revisions share a number: the current one, else the retired one, else the last.
  numbered: sql`(${currentRiskAssessment()} or (
    not exists (
      select 1 from risk_assessment o
      where o.series_id = ${riskAssessment.seriesId} and o.cancelled_at is null
        and o.retired_at is null and o.status <> 'superseded'
    ) and ${riskAssessment.id} = (
      select o.id from risk_assessment o where o.series_id = ${riskAssessment.seriesId}
      order by (o.status = 'approved') desc, o.revision desc limit 1
    )
  ))`,
  ended: {
    condition: sql`(${riskAssessment.cancelledAt} is not null or ${riskAssessment.retiredAt} is not null)`,
    as: sql`case when ${riskAssessment.cancelledAt} is not null then 'cancelled' else 'retired' end`,
  },
  select: () => ({
    title: riskAssessment.title,
    revision: riskAssessment.revision,
    status: riskAssessment.status,
  }),
  toResult: (row) => ({
    title: { en: row.title as string, ar: row.title as string },
    detail: null,
    status: row.status as string,
    reference: (projectCode) =>
      riskAssessmentReference(
        projectCode,
        Number(row.number),
        Number(row.revision),
      ),
    path: `risk-assessments/${String(row.id)}`,
  }),
};
