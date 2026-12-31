/**
 * Inspection module — public contract (Sprint 10: PLT-32, US-031 – US-039; D-59, D-60).
 *
 * Purpose: the one inspection engine (Doc 10). Company templates with immutable published
 * versions (T-76); project inspections pinned to one version (T-77) with the D-12 workflow
 * (T-78), capture with photos online and offline (T-80, T-83), scoring (T-81), findings and
 * corrective actions through the action engine (T-79).
 * Dependencies: identity (permissions, audiences, names), project (projects, places, record
 * numbers, the project guard), action (`ActionEngine`, `ActionDirectory`, the source registry),
 * company (time zones for the daily job), subscription (storage), platform/audit-log, activity,
 * notification, reminders, file-storage, comment, sync.
 */
import { inspectionListExport } from './inspection-list-export';
import { ENVIRONMENT_TEMPLATE_CATEGORY } from '@hse/shared';
import { and, eq, or } from 'drizzle-orm';

import { registerSyncEntity } from '../../platform/sync';
import { registerActionSource } from '../action';
import { ProjectDirectory, registerPlaceUsage } from '../project';
import {
  inspection,
  inspectionCategory,
  inspectionFinding,
  inspectionTemplate,
} from './inspection.schema';
import { inspectionItemSyncEntity, inspectionSyncEntity } from './inspection-sync';
import { onFindingActionChanged } from './inspection-workflow';
import { registerDashboardSource } from '../../platform/dashboard';
import { inspectionFindingsReport, inspectionSummaryReport } from './inspection-list-reports';
import { registerReport } from '../../platform/reporting';
import { registerCalendarSource } from '../../platform/calendar';
import { registerSearchSource } from '../../platform/search';
import { inspectionCalendarSource } from './inspection-calendar';
import { inspectionRecordReport } from './inspection-report';
import { inspectionSearchSource } from './inspection-search';
import { inspectionDashboardSource } from './inspection-dashboard';

// PLT-44: one source of global search.
registerSearchSource(inspectionSearchSource);
// US-118: its entries in the calendar.
registerCalendarSource(inspectionCalendarSource);
// PLT-46: its figures on the dashboards.
registerDashboardSource(inspectionDashboardSource);
// US-070: its list as an Excel file.
registerReport(inspectionListExport);
// The reports about many records.
registerReport(inspectionFindingsReport);
registerReport(inspectionSummaryReport);
// PLT-45: the PDF of one record.
registerReport(inspectionRecordReport);

// T-39: a place used by any inspection (cancelled included) can't be deleted.
registerPlaceUsage({
  module: 'inspection',
  async countRecordsUsing(db, placeId) {
    const rows = await db
      .select({ id: inspection.id })
      .from(inspection)
      .where(or(eq(inspection.areaId, placeId), eq(inspection.locationId, placeId), eq(inspection.workZoneId, placeId)))
      .limit(1)
      .all();
    return rows.length;
  },
});

// T-79: actions raised from findings link back to the finding and its inspection.
registerActionSource({
  module: 'inspection',
  async describe(db, companyId, findingId) {
    const found = await db
      .select({ finding: inspectionFinding, parent: inspection, category: inspectionCategory.seedKey })
      .from(inspectionFinding)
      .innerJoin(inspection, eq(inspection.id, inspectionFinding.inspectionId))
      .innerJoin(inspectionTemplate, eq(inspectionTemplate.id, inspection.templateId))
      .innerJoin(inspectionCategory, eq(inspectionCategory.id, inspectionTemplate.categoryId))
      .where(and(eq(inspectionFinding.companyId, companyId), eq(inspectionFinding.id, findingId)))
      .get();
    if (!found) return null;
    const project = await new ProjectDirectory(db).get(companyId, found.parent.projectId);
    if (!project) return null;
    const reference = `${project.code}-INS-${String(found.parent.number).padStart(4, '0')}`;
    return {
      label: `${reference} · Finding ${String(found.finding.seq)}`,
      href: `/projects/${project.id}/inspections/${found.parent.id}#finding-${found.finding.id}`,
      projectId: project.id,
      // T-143
      topic: found.category === ENVIRONMENT_TEMPLATE_CATEGORY.key ? 'environment' : null,
    };
  },
  onActionChanged: onFindingActionChanged,
});

registerSyncEntity(inspectionSyncEntity);
registerSyncEntity(inspectionItemSyncEntity);

export {
  InspectionDirectory,
  type InspectionTemplateFacts,
  type SubjectInspection,
} from './inspection-directory';
export {
  type InspectableInput,
  type InspectionChange,
  type InspectionSubject,
  registerInspectionSubject,
} from './inspection-subjects';
export { InspectionSubjectInvalidError } from './inspection.errors';
export { environmentInspections } from './environment-overview';
export { checklistContent } from './starter-content';
export { TemplateService } from './template.service';
export { inspectionDueJob } from './due.job';
export {
  inspectionCategoryRoutes,
  inspectionMeRoutes,
  inspectionTemplateRoutes,
  projectInspectionRoutes,
} from './inspection.routes';
export { inspection } from './inspection.schema';
