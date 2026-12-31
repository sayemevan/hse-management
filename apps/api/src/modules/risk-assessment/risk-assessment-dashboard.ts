import { riskAssessmentReference } from '@hse/shared';
import { and, asc, eq, sql } from 'drizzle-orm';

import {
  type DashboardSource,
  figuresOf,
  seenRows,
  totalOfAll,
  typed,
  upcomingDays,
  WAITING_LIMIT,
  waitingOf,
} from '../../platform/dashboard';
import { riskAssessment } from './risk-assessment.schema';
import {
  riskAssessmentFilter,
  riskAssessmentVisibility,
  waitsForAssessor,
} from './risk-assessment.service';

const VIEW = 'projects.risk_assessments.view';
const columns = {
  id: riskAssessment.id,
  projectId: riskAssessment.projectId,
  number: riskAssessment.number,
  revision: riskAssessment.revision,
  title: riskAssessment.title,
  reviewDueOn: riskAssessment.reviewDueOn,
};
type Row = Record<string, unknown>;
const referenceOf = (row: Row) => (projectCode: string) =>
  riskAssessmentReference(projectCode, Number(row.number), Number(row.revision));

/** PLT-46: risk assessments on the dashboards. */
export const riskAssessmentDashboardSource: DashboardSource = {
  module: 'risk_assessments',
  permission: VIEW,
  figures: (input) =>
    figuresOf(
      input,
      riskAssessment,
      riskAssessment,
      seenRows(input, riskAssessment.projectId, VIEW, (granted) =>
        riskAssessmentVisibility(input.viewer.userId, granted),
      ),
      { overdue_risk_assessments: riskAssessmentFilter('review_overdue', input.today) },
    ),
  waiting: (input) => {
    const approve = seenRows(input, riskAssessment.projectId, 'projects.risk_assessments.approve');
    if (!approve) return [];
    return [
      waitingOf(
        'risk_assessment_approve',
        input.db
          .select({ ...columns, total: totalOfAll() })
          .from(riskAssessment)
          .where(
            and(
              eq(riskAssessment.companyId, input.viewer.companyId),
              approve,
              waitsForAssessor(input.viewer.userId),
            ),
          )
          .orderBy(asc(riskAssessment.submittedAt))
          .limit(WAITING_LIMIT),
        (row) => ({
          id: String(row.id),
          projectId: String(row.projectId),
          reference: referenceOf(row),
          title: typed(row.title),
          dueOn: null,
          at: null,
          path: `risk-assessments/${String(row.id)}`,
        }),
      ),
    ];
  },
  upcoming: (input) => {
    const seen = seenRows(input, riskAssessment.projectId, VIEW);
    if (!seen) return [];
    const { first, last } = upcomingDays(input);
    return [
      {
        statement: input.db
          .select(columns)
          .from(riskAssessment)
          .where(
            and(
              eq(riskAssessment.companyId, input.viewer.companyId),
              riskAssessmentFilter('approved', input.today),
              sql`${riskAssessment.reviewDueOn} between ${first} and ${last}`,
              seen,
            ),
          )
          .orderBy(asc(riskAssessment.reviewDueOn))
          .limit(WAITING_LIMIT),
        read: (rows) =>
          rows.map((row) => ({
            kind: 'risk_assessment_review',
            id: String(row.id),
            date: String(row.reviewDueOn),
            at: null,
            reference: referenceOf(row),
            title: typed(row.title),
            record: null,
            path: `risk-assessments/${String(row.id)}`,
          })),
      },
    ];
  },
};
