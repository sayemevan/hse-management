import { sql } from "drizzle-orm";

import { acrossProjects, type SearchSource } from "../../platform/search";
import { safetyEvent } from "./safety-event.schema";
import { safetyEventVisibility } from "./safety-event.service";

/** PLT-44: events by title. Descriptions often name injured people and aren't searched. */
export const safetyEventSearchSource: SearchSource = {
  type: "safety_event",
  table: safetyEvent,
  id: safetyEvent.id,
  companyId: safetyEvent.companyId,
  searchKey: safetyEvent.searchKey,
  updatedAt: safetyEvent.updatedAt,
  projectId: safetyEvent.projectId,
  number: safetyEvent.number,
  status: safetyEvent.status,
  date: { column: safetyEvent.occurredAt, kind: "instant" },
  person: safetyEvent.reportedBy,
  visible: (viewer) =>
    acrossProjects(
      viewer,
      safetyEvent.projectId,
      (granted) => safetyEventVisibility(viewer.userId, granted) ?? true,
    ),
  ended: {
    condition: sql`${safetyEvent.voidedAt} is not null`,
    as: sql`'voided'`,
  },
  select: () => ({ title: safetyEvent.title, status: safetyEvent.status }),
  toResult: (row) => ({
    title: { en: row.title as string, ar: row.title as string },
    detail: null,
    status: row.status as string,
    path: `safety-events/${String(row.id)}`,
  }),
};
