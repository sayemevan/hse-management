import { sql } from 'drizzle-orm';

import { acrossProjects, type SearchSource } from '../../platform/search';
import { drillVisibility, emergencyAccess } from './emergency-context';
import { emergencyDrill } from './emergency.schema';

/** PLT-44: drills. Planned ones only for the people who run them (T-151). */
export const drillSearchSource: SearchSource = {
  type: 'drill',
  table: emergencyDrill,
  id: emergencyDrill.id,
  companyId: emergencyDrill.companyId,
  searchKey: emergencyDrill.searchKey,
  updatedAt: emergencyDrill.updatedAt,
  projectId: emergencyDrill.projectId,
  number: emergencyDrill.number,
  status: emergencyDrill.status,
  date: {
    column: sql`coalesce(${emergencyDrill.heldAt}, ${emergencyDrill.plannedAt})`,
    kind: 'instant',
  },
  person: emergencyDrill.coordinatorId,
  visible: (viewer) =>
    acrossProjects(viewer, emergencyDrill.projectId, (granted) => {
      const access = emergencyAccess(granted);
      return access.view && (drillVisibility(access) ?? true);
    }),
  ended: { condition: sql`${emergencyDrill.cancelledAt} is not null`, as: sql`'cancelled'` },
  select: () => ({ title: emergencyDrill.title, status: emergencyDrill.status }),
  toResult: (row) => ({
    title: { en: row.title as string, ar: row.title as string },
    detail: null,
    status: row.status as string,
    path: `emergency/drills/${String(row.id)}`,
  }),
};
