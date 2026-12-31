# US-065 — Project Dashboard (delivers US-023)

| Field    | Value                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Epic     | Epic 10 — Reports & Dashboard; Epic 03 — Projects (Doc 14)                                                                           |
| Priority | Must                                                                                                                                 |
| Status   | Approved                                                                                                                             |
| Sources  | Doc 08 §8; Doc 17 "Project Dashboard"; dashboards of Docs 09 §14, 10 §15, 11 §15, 12 §13, 13 §14; Doc 30; T-171, T-172; O-328, O-334 |

## Business Goal

Anyone on the project sees its safety position in half a minute.

## User Story

As a **Project Manager**, I want my project's open risks and late work on one page, so that I can run the morning meeting from it.

## Description

The project opens on a new first tab, **Dashboard**. Today's Overview tab becomes **Details** and moves to second place, unchanged.

**Attention** — only what is above zero, in this order:

| Tile                                                     | Opens                      |
| -------------------------------------------------------- | -------------------------- |
| Critical and High events open                            | Safety events, that filter |
| Permits expired but not closed                           | Permits, `expired_open`    |
| Overdue investigations                                   | Safety events, `overdue`   |
| Overdue actions                                          | Actions, overdue           |
| Overdue inspections                                      | Inspections, `overdue`     |
| Equipment not available                                  | Equipment, `unavailable`   |
| Equipment checks overdue                                 | Equipment, `overdue`       |
| Risk assessments past review                             | Risk assessments           |
| Workers who need attention (records expired or expiring) | Workforce, needs attention |

**Now**

| Tile                      | Doc 08 §8 name             |
| ------------------------- | -------------------------- |
| Permits in force          | Active permits             |
| Permits waiting           | —                          |
| Open hazards              | Open hazards               |
| Open incidents            | Open incidents             |
| Inspections planned today | Today's inspections        |
| Open actions              | Pending corrective actions |
| Inspections to review     | —                          |

**Coming up** — the next 7 days, up to 10 lines: permits ending, inspections planned, actions due, worker records and equipment certificates expiring, risk assessment reviews, drills planned. This is Doc 08's "Upcoming expirations" and Doc 30's "Upcoming tasks".

**Charts (2)**: safety events per month by family, last 12 months; actions raised and closed per month, last 6 months.

**Recent activity** — the last 5 timeline entries for holders of `projects.timeline.view`, with a link to the timeline.

## Actors

Everyone who may view the project.

## Preconditions

- The project exists and isn't archived. An archived project opens on **Details**; its Dashboard tab says that archived projects have no dashboard and links to the lists.

## User Flow

1. A project manager opens RMX-02 → Dashboard → "Overdue actions 7" → the seven actions.
2. Back → the dashboard, at the same place.

## Functional Requirements

The system shall:

1. Show each tile only to people who may open its list.
2. Show nothing but "Nothing is overdue" in Attention when all are zero.
3. Hide an **unannounced drill** in "Coming up" from everyone who can't see it in the drill list.
4. Name equipment and worker certificates by type and person only for people who may open that record.
5. Keep existing links to `/projects/{id}` working. The status and archive functions stay on Details.

## Validation Rules

None.

## Permission Rules

`projects.view` for the page; each tile, line and chart needs its module's `.view`. People who only see their own reports (workers) get no safety event numbers.

## Database Impact

None.

## API Requirements

- `GET /projects/{id}/dashboard` → `{ attention, now, upcoming, charts, activity, generatedAt, unavailable }`.

## UI Requirements

- At 375 px: Attention, Now, Coming up, charts, activity, one below the other.
- "Attention" never relies on red alone: icon and words.

## Error Handling

As PLT-46. No access to the project: `404`, as today.

## Notifications

None.

## Audit Requirements

None.

## Acceptance Criteria

- The six items of Doc 08 §8 are on the page.
- Every number equals the total of the list it opens, for each role.
- A client sees only what the client may open.

## Test Scenarios

- **Positive:** full demo project; new empty project; each role; the 7-day window at its edges.
- **Negative:** unannounced drill as a worker; archived project; no permission for permits; one failing source.

## Future Improvements

Choosing an area; a screen for the site office that refreshes by itself; a dashboard PDF.
