import { riskAssessmentReference } from "@hse/shared";
import { sql } from "drizzle-orm";

import { type CalendarSource, inProjects, stateAfter } from "../../platform/calendar";
import { typed } from "../../platform/dashboard";
import { riskAssessmentSearchSource } from "./risk-assessment-search";
import { riskAssessment } from "./risk-assessment.schema";
import { riskAssessmentFilter } from "./risk-assessment.service";

/** US-118: the review date of the approved revision. */
export const riskAssessmentCalendarSource: CalendarSource = {
  kind: "risk_assessment_review",
  rows: (input) => {
    const seen = inProjects(
      input,
      {
        companyId: sql`${riskAssessment.companyId}`,
        projectId: sql`${riskAssessment.projectId}`,
      },
      riskAssessmentSearchSource.visible(input.viewer),
    );
    if (!seen) return null;
    return {
      from: sql`${riskAssessment}`,
      where: [
        ...seen,
        riskAssessmentFilter("approved", input.today),
        input.mine ? sql`${riskAssessment.ownerId} = ${input.viewer.userId}` : undefined,
      ],
      on: { day: sql`${riskAssessment.reviewDueOn}` },
      id: sql`${riskAssessment.id}`,
      projectId: sql`${riskAssessment.projectId}`,
      order: sql`${riskAssessment.number}`,
      select: {
        number: sql`${riskAssessment.number}`,
        revision: sql`${riskAssessment.revision}`,
        kind: sql`${riskAssessment.kind}`,
        title: sql`${riskAssessment.title}`,
      },
      read: (row) => ({
        reference: (projectCode) =>
          riskAssessmentReference(projectCode, Number(row.number), Number(row.revision)),
        title: typed(row.title),
        state: stateAfter(row.date, input.today, "overdue"),
        path: `risk-assessments/${String(row.id)}`,
      }),
    };
  },
};
