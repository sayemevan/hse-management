import { sql } from "drizzle-orm";

import { type CalendarSource, inProjects, stateAfter } from "../../platform/calendar";
import { numbered, typed } from "../../platform/dashboard";
import { acrossProjects } from "../../platform/search";
import { safetyEvent, safetyEventInvestigation } from "./safety-event.schema";
import { teamEventIds } from "./safety-event.service";

/**
 * US-118: the due date of an investigation. Not for someone who only reported the event: they
 * don't read the investigation (O-167).
 */
export const investigationCalendarSource: CalendarSource = {
  kind: "investigation_due",
  rows: (input) => {
    const { viewer } = input;
    const seen = inProjects(
      input,
      {
        companyId: sql`${safetyEvent.companyId}`,
        projectId: sql`${safetyEvent.projectId}`,
      },
      acrossProjects(
        viewer,
        safetyEvent.projectId,
        (granted) => granted.has("projects.safety_events.view") || teamEventIds(viewer.userId),
      ),
    );
    if (!seen) return null;
    return {
      from: sql`${safetyEvent} inner join ${safetyEventInvestigation} on ${safetyEventInvestigation.eventId} = ${safetyEvent.id}`,
      where: [
        ...seen,
        sql`${safetyEvent.voidedAt} is null and ${safetyEvent.status} = 'under_investigation'`,
        sql`${safetyEventInvestigation.completedAt} is null`,
        input.mine ? sql`${safetyEventInvestigation.leadId} = ${viewer.userId}` : undefined,
      ],
      on: { day: sql`${safetyEventInvestigation.dueOn}` },
      id: sql`${safetyEvent.id}`,
      projectId: sql`${safetyEvent.projectId}`,
      order: sql`${safetyEvent.number}`,
      select: {
        number: sql`${safetyEvent.number}`,
        title: sql`${safetyEvent.title}`,
      },
      read: (row) => ({
        reference: numbered("EVT", row.number),
        title: typed(row.title),
        state: stateAfter(row.date, input.today, "overdue"),
        path: `safety-events/${String(row.id)}`,
      }),
    };
  },
};
