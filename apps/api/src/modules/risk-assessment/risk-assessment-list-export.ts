import { exportWords, inOrder, listExport, listReader } from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { placeName } from '../project';
import { registerRows, riskCells } from './risk-assessment-list-report';
import { riskAssessment } from './risk-assessment.schema';
import { riskAssessmentRows } from './risk-assessment.service';

/** US-070: the risk assessments of a project, as its register shows them to this person. */
export const riskAssessmentListExport = listExport('risk_assessments.list', {
  title: 'riskList',
  table: riskAssessment,
  id: riskAssessment.id,
  rows: (input) => riskAssessmentRows(input.filters, listReader(input)),
  filters: async (input) => {
    const { filters, db, company } = input;
    const { filterOf, filter, on, typed, days } = exportWords(input);
    const place = await placeName(db, company.id, input.projects[0]?.id, filters.place);
    return [
      filterOf('view', 'riskFilter', filters.filter),
      filterOf('kind', 'riskKind', filters.kind),
      filterOf('remainingRisk', 'riskBand', filters.band),
      days('approvedOn', filters.from, filters.to),
      filter('place', place, filters.place !== undefined),
      on('withOlder', filters.all),
      typed('search', filters.search),
    ];
  },
  cells: async (input, ids) => {
    const { column, label } = exportWords(input);
    const rows = await inOrder(ids, (group) =>
      registerRows(input.db).where(inJson(riskAssessment.id, group)).all(),
    );
    return riskCells(input, rows, {
      column: column('status', 'status'),
      of: (row) =>
        label(
          'riskStatus',
          row.cancelledAt
            ? 'cancelled'
            : row.retiredAt
              ? 'retired'
              : row.status === 'submitted' && row.reviewStartedAt
                ? 'underReview'
                : row.status,
        ),
    });
  },
});
