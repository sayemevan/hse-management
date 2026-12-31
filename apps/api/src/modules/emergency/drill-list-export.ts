import { drillReference, evacuationMinutes } from '@hse/shared';

import { exportWords, inOrder, listExport, listReader } from '../../platform/reporting';
import { inJson } from '../../platform/search';
import { DRILL_COUNTS, drillRows } from './drill.service';
import { emergencyAccess } from './emergency-context';
import { emergencyDrill } from './emergency.schema';

const ms = (at: Date | null) => at?.getTime() ?? null;

/** US-070: the drills of a project with their counts, never who took part. */
export const drillListExport = listExport('drills.register', {
  title: 'drillList',
  table: emergencyDrill,
  id: emergencyDrill.id,
  rows: (input) => {
    const reader = listReader(input);
    return drillRows(input.filters, { ...reader, access: emergencyAccess(reader.granted) });
  },
  filters: (input) => {
    const { filters } = input;
    const { filterOf, on, days } = exportWords(input);
    return Promise.resolve([
      filterOf('type', 'drillType', filters.type),
      filterOf('status', 'drillStatus', filters.status),
      days('dates', filters.from, filters.to),
      on('withCancelled', filters.cancelled),
    ]);
  },
  cells: async (input, ids) => {
    const { column, label } = exportWords(input);
    const rows = await inOrder(ids, (group) =>
      input.db
        .select({
          id: emergencyDrill.id,
          number: emergencyDrill.number,
          type: emergencyDrill.type,
          title: emergencyDrill.title,
          status: emergencyDrill.status,
          cancelledAt: emergencyDrill.cancelledAt,
          plannedAt: emergencyDrill.plannedAt,
          heldAt: emergencyDrill.heldAt,
          alarmAt: emergencyDrill.alarmAt,
          accountedAt: emergencyDrill.accountedAt,
          result: emergencyDrill.result,
          tookPart: DRILL_COUNTS.tookPart,
          missing: DRILL_COUNTS.missing,
          headcount: DRILL_COUNTS.headcount,
        })
        .from(emergencyDrill)
        .where(inJson(emergencyDrill.id, group))
        .all(),
    );
    const code = input.projects[0]?.code ?? '';
    return {
      columns: [
        column('reference', 'reference'),
        column('type', 'status'),
        column('title'),
        column('status', 'status'),
        column('plannedOn', 'datetime'),
        column('heldOn', 'datetime'),
        column('result', 'status'),
        column('evacuationMinutes', 'number'),
        column('tookPart', 'number'),
        column('headcount', 'number'),
        column('missingPeople', 'number'),
      ],
      rows: rows.map((row) => {
        // Before a drill is held nobody has taken part in it.
        const counted = row.heldAt !== null;
        return [
          drillReference(code, row.number),
          label('drillType', row.type),
          row.title,
          row.cancelledAt
            ? label('inspectionStatus', 'cancelled')
            : label('drillStatus', row.status),
          ms(row.plannedAt),
          ms(row.heldAt),
          row.result && label('drillResult', row.result),
          evacuationMinutes(ms(row.alarmAt), ms(row.accountedAt)),
          counted ? row.tookPart : null,
          counted ? row.headcount : null,
          counted ? row.missing : null,
        ];
      }),
    };
  },
});
