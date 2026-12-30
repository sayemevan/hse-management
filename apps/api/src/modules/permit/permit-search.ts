import { sql } from "drizzle-orm";

import { acrossProjects, type SearchSource } from "../../platform/search";
import { permit } from "./permit.schema";
import { permitVisibility } from "./permit.service";

/** PLT-44: permits, as their list shows them (T-111). */
export const permitSearchSource: SearchSource = {
  type: "permit",
  table: permit,
  id: permit.id,
  companyId: permit.companyId,
  searchKey: permit.searchKey,
  updatedAt: permit.updatedAt,
  projectId: permit.projectId,
  number: permit.number,
  status: permit.status,
  date: { column: permit.startsAt, kind: "instant" },
  person: permit.requesterId,
  visible: (viewer) =>
    acrossProjects(
      viewer,
      permit.projectId,
      (granted) => permitVisibility(viewer.userId, granted) ?? true,
    ),
  ended: {
    condition: sql`(${permit.cancelledAt} is not null or ${permit.rejectedAt} is not null)`,
    as: sql`case when ${permit.cancelledAt} is not null then 'cancelled' else 'rejected' end`,
  },
  select: () => ({ description: permit.description, status: permit.status }),
  toResult: (row) => ({
    title: { en: row.description as string, ar: row.description as string },
    detail: null,
    status: row.status as string,
    path: `permits/${String(row.id)}`,
  }),
};
