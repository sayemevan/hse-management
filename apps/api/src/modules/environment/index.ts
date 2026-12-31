/**
 * Environment module — public contract (Sprint 16: PLT-41, US-103, US-105; D-77, D-78).
 *
 * Purpose: waste types and waste records, and the overview of the Environment tab. Observations
 * and spills are safety events (T-140), environmental inspections are inspections, and
 * environmental actions are actions with a topic (T-143): their modules own them.
 * Dependencies: safety-event, inspection and action (the overview parts, `ActionEngine`, the
 * source registry), identity, project, subscription (storage), platform/audit-log, activity,
 * file-storage. None of them imports this module.
 */
import { registerReport } from '../../platform/reporting';
import { wasteListExport } from './waste-list-export';
import { and, eq, or } from 'drizzle-orm';

import { registerActionSource } from '../action';
import { ProjectDirectory, registerPlaceUsage } from '../project';
import { wasteRecord } from './environment.schema';
import { wasteLabel } from './waste.service';
import { registerSearchSource } from '../../platform/search';
import { wasteSearchSource } from './waste-search';

// US-070: its list as an Excel file.
registerReport(wasteListExport);
// PLT-44: one source of global search.
registerSearchSource(wasteSearchSource);

// T-39: a place used by any waste record (voided included) can't be deleted.
registerPlaceUsage({
  module: 'environment',
  async countRecordsUsing(db, placeId) {
    const rows = await db
      .select({ id: wasteRecord.id })
      .from(wasteRecord)
      .where(
        or(
          eq(wasteRecord.areaId, placeId),
          eq(wasteRecord.locationId, placeId),
          eq(wasteRecord.workZoneId, placeId),
        ),
      )
      .limit(1)
      .all();
    return rows.length;
  },
});

// T-57, T-143: actions raised from a waste record.
registerActionSource({
  module: 'environment',
  async describe(db, companyId, recordId) {
    const row = await db
      .select()
      .from(wasteRecord)
      .where(and(eq(wasteRecord.companyId, companyId), eq(wasteRecord.id, recordId)))
      .get();
    const project = row ? await new ProjectDirectory(db).get(companyId, row.projectId) : null;
    if (!row || !project) return null;
    return {
      label: wasteLabel(project.code, row),
      href: `/projects/${project.id}/environment/waste/${row.id}`,
      projectId: project.id,
      topic: 'environment',
    };
  },
});

export { environmentSettingsRoutes, projectEnvironmentRoutes } from './environment.routes';
