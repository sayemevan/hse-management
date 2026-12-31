/**
 * Equipment module — public contract (Sprint 15: PLT-40, US-095 – US-100; D-74, D-75).
 *
 * Purpose: one company register of equipment, assigned to projects by date and on several at once
 * (T-135); inspected through the inspection engine as an inspection subject (T-129), with
 * schedules (T-133), certificates (T-134) and maintenance records; holds, the only thing that
 * makes equipment unavailable (T-132); a history nobody can delete (T-136).
 * Dependencies: inspection (the subject registry, `InspectionDirectory`, `TemplateService` for the
 * starter templates), action (`ActionEngine`, the source registry), identity, project, company
 * (time zones), subscription (storage), platform/audit-log, activity, notification, reminders,
 * file-storage. The inspection module never imports this one.
 * Other modules use `EquipmentDirectory` and never read the equipment tables.
 */
import { registerReport } from '../../platform/reporting';
import { equipmentListExport, equipmentRegisterExport } from './equipment-list-export';
import { EQUIPMENT_SUBJECT } from '@hse/shared';
import { and, eq, or } from 'drizzle-orm';

import { registerActionSource } from '../action';
import { registerInspectionSubject } from '../inspection';
import { registerPlaceUsage } from '../project';
import { equipmentLabel } from './equipment-context';
import { EquipmentDirectory } from './equipment-directory';
import { equipmentInspectionSubject } from './equipment-subject';
import { equipment, equipmentAssignment, equipmentHold } from './equipment.schema';
import { registerDashboardSource } from '../../platform/dashboard';
import { registerCalendarSource } from '../../platform/calendar';
import { registerSearchSource } from '../../platform/search';
import { equipmentCertificateCalendarSource, equipmentInspectionCalendarSource } from './equipment-calendar';
import { equipmentSearchSource } from './equipment-search';
import { equipmentDashboardSource } from './equipment-dashboard';

// US-070: its list as an Excel file.
registerReport(equipmentListExport);
registerReport(equipmentRegisterExport);
// PLT-44: one source of global search.
registerSearchSource(equipmentSearchSource);
// US-118: its entries in the calendar.
registerCalendarSource(equipmentInspectionCalendarSource);
registerCalendarSource(equipmentCertificateCalendarSource);
// PLT-46: its figures on the dashboards.
registerDashboardSource(equipmentDashboardSource);

registerInspectionSubject(equipmentInspectionSubject);

// T-39: a place where equipment is or was can't be deleted.
registerPlaceUsage({
  module: 'equipment',
  async countRecordsUsing(db, placeId) {
    const rows = await db
      .select({ id: equipmentAssignment.id })
      .from(equipmentAssignment)
      .where(
        or(
          eq(equipmentAssignment.areaId, placeId),
          eq(equipmentAssignment.locationId, placeId),
          eq(equipmentAssignment.workZoneId, placeId),
        ),
      )
      .limit(1)
      .all();
    return rows.length;
  },
});

// T-57: actions raised from a hold link back to the item.
registerActionSource({
  module: EQUIPMENT_SUBJECT,
  async describe(db, companyId, holdId) {
    const found = await db
      .select({ item: equipment, hold: equipmentHold })
      .from(equipmentHold)
      .innerJoin(equipment, eq(equipment.id, equipmentHold.equipmentId))
      .where(and(eq(equipmentHold.companyId, companyId), eq(equipmentHold.id, holdId)))
      .get();
    if (!found?.hold.projectId) return null;
    const what = found.hold.kind === 'reported_unsafe' ? 'Reported unsafe' : 'Failed inspection';
    return {
      label: `${equipmentLabel(found.item)} · ${what}`,
      href: `/projects/${found.hold.projectId}/equipment/${found.item.id}`,
      projectId: found.hold.projectId,
    };
  },
});

export { EquipmentDirectory };
export { equipmentDueJob } from './due.job';
export {
  equipmentRoutes,
  equipmentSettingsRoutes,
  projectEquipmentRoutes,
} from './equipment.routes';
