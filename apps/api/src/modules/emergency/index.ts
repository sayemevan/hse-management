/**
 * Emergency module — public contract (Sprint 16: PLT-42, US-106 – US-110; D-77, D-78).
 *
 * Purpose: emergency contacts, one approved response plan per project (T-147), drills and
 * response logs (T-148), the offline pack (T-149) and the daily reminders (T-151). Emergency
 * equipment is equipment (T-146): that module owns it.
 * Dependencies: equipment (the list), safety-event (the linked event), workforce (crew),
 * action (`ActionEngine`, the source registry), identity, project, company, subscription
 * (storage), platform/audit-log, activity, notification, reminders, jobs, file-storage. Only
 * the notifications module imports this one (`EmergencyDirectory`).
 */
import { registerReport } from '../../platform/reporting';
import { drillListExport } from './drill-list-export';
import { drillReference, responseReference } from '@hse/shared';
import { and, eq, or, sql } from 'drizzle-orm';

import { registerActionSource } from '../action';
import { ProjectDirectory, registerPlaceUsage } from '../project';
import {
  emergencyDrill,
  emergencyImprovement,
  emergencyPlan,
  emergencyResponse,
} from './emergency.schema';
import { improvementLabel } from './record.service';
import { registerDashboardSource } from '../../platform/dashboard';
import { registerCalendarSource } from '../../platform/calendar';
import { registerSearchSource } from '../../platform/search';
import { drillCalendarSource, planReviewCalendarSource } from './emergency-calendar';
import { drillSearchSource } from './drill-search';
import { drillDashboardSource } from './drill-dashboard';

// US-070: its list as an Excel file.
registerReport(drillListExport);
// PLT-44: one source of global search.
registerSearchSource(drillSearchSource);
// US-118: its entries in the calendar.
registerCalendarSource(drillCalendarSource);
registerCalendarSource(planReviewCalendarSource);
// PLT-46: its figures on the dashboards.
registerDashboardSource(drillDashboardSource);

// T-39: a place used by a drill, a response log or an assembly point can't be deleted.
registerPlaceUsage({
  module: 'emergency',
  async countRecordsUsing(db, placeId) {
    const inRow = (table: typeof emergencyDrill | typeof emergencyResponse) =>
      or(
        eq(table.areaId, placeId),
        eq(table.locationId, placeId),
        eq(table.workZoneId, placeId),
      );
    const [drills, responses, plans] = await Promise.all([
      db.select({ id: emergencyDrill.id }).from(emergencyDrill).where(inRow(emergencyDrill)).limit(1).all(),
      db
        .select({ id: emergencyResponse.id })
        .from(emergencyResponse)
        .where(inRow(emergencyResponse))
        .limit(1)
        .all(),
      db
        .select({ id: emergencyPlan.id })
        .from(emergencyPlan)
        .where(sql`instr(${emergencyPlan.content}, ${placeId}) > 0`)
        .limit(1)
        .all(),
    ]);
    return drills.length + responses.length + plans.length;
  },
});

// T-57: actions raised from an improvement of a drill or a response log.
registerActionSource({
  module: 'emergency',
  async describe(db, companyId, improvementId) {
    const row = await db
      .select()
      .from(emergencyImprovement)
      .where(
        and(
          eq(emergencyImprovement.companyId, companyId),
          eq(emergencyImprovement.id, improvementId),
        ),
      )
      .get();
    const project = row ? await new ProjectDirectory(db).get(companyId, row.projectId) : null;
    if (!row || !project) return null;
    const table = row.ownerKind === 'drill' ? emergencyDrill : emergencyResponse;
    const owner = await db
      .select({ number: table.number })
      .from(table)
      .where(eq(table.id, row.ownerId))
      .get();
    if (!owner) return null;
    const reference =
      row.ownerKind === 'drill'
        ? drillReference(project.code, owner.number)
        : responseReference(project.code, owner.number);
    const list = row.ownerKind === 'drill' ? 'drills' : 'responses';
    return {
      label: improvementLabel(reference, row.seq),
      href: `/projects/${project.id}/emergency/${list}/${row.ownerId}`,
      projectId: project.id,
    };
  },
});

export { emergencyDueJob } from './due.job';
export { EmergencyDirectory } from './emergency-directory';
export { projectEmergencyRoutes } from './emergency.routes';
