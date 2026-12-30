import { registerEmergency } from '@/modules/emergency/emergency-offline';
import { registerEquipment } from '@/modules/equipment/equipment-offline';
import { registerInspections } from '@/modules/inspections/inspection-offline';
import { registerSafetyEvents } from '@/modules/safety-events/safety-event-offline';

import { registerSyncProbe } from './dev/sync-probe';

/**
 * T-72: the record types that can be captured offline, registered once on the client.
 * Sprint 9 added the development probe (O-116); Sprint 10 the inspections (T-80); Sprint 11
 * the safety event reports (T-90); Sprint 15 the equipment pack (T-138); Sprint 16
 * the emergency pack (T-149).
 */
export function registerOfflineModules(): void {
  registerInspections();
  registerSafetyEvents();
  registerEquipment();
  registerEmergency();
  if (process.env.NODE_ENV !== 'production') registerSyncProbe();
}
