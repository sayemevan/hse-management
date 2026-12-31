import { type SQL, sql } from "drizzle-orm";

import { type CalendarSource, inProjects } from "../../platform/calendar";
import { numbered, typed } from "../../platform/dashboard";
import { permitSearchSource } from "./permit-search";
import { permit } from "./permit.schema";

/** What the calendar and the dashboard's next days leave out: these permits don't happen. */
export function standingPermits(): SQL {
  return sql`(${permit.status} <> 'draft' and ${permit.cancelledAt} is null and ${permit.rejectedAt} is null)`;
}

/** US-118: on every day from its start to its end. */
export const permitCalendarSource: CalendarSource = {
  kind: "permit",
  rows: (input) => {
    const seen = inProjects(
      input,
      { companyId: sql`${permit.companyId}`, projectId: sql`${permit.projectId}` },
      permitSearchSource.visible(input.viewer),
    );
    if (!seen) return null;
    const { userId } = input.viewer;
    return {
      from: sql`${permit}`,
      where: [
        ...seen,
        standingPermits(),
        input.mine
          ? sql`(${permit.requesterId} = ${userId} or ${permit.personInChargeId} = ${userId})`
          : undefined,
      ],
      on: { starts: sql`${permit.startsAt}`, ends: sql`${permit.endsAt}` },
      id: sql`${permit.id}`,
      projectId: sql`${permit.projectId}`,
      order: sql`${permit.number}`,
      select: {
        number: sql`${permit.number}`,
        status: sql`${permit.status}`,
        description: sql`${permit.description}`,
      },
      read: (row) => ({
        reference: numbered("PTW", row.number),
        title: typed(row.description),
        state:
          row.status === "closed"
            ? "done"
            : row.status === "expired" || Number(row.endsAt) <= input.now
              ? "expired"
              : null,
        path: `permits/${String(row.id)}`,
      }),
    };
  },
};
