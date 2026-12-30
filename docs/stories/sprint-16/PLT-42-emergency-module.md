# PLT-42 — Emergency Module: Model, Visibility, Offline Pack, Daily Job, History Protection

| Field    | Value                                                                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 28 — Epic 13: Emergency Management)                                                                                     |
| Priority | Must                                                                                                                                          |
| Status   | Approved                                                                                                                                      |
| Sources  | Doc 28 (all); Doc 08 §11 "Emergency Plan"; Master Rules "Module Independence", Rule 15; T-39, T-57, T-72; T-145, T-148 – T-151; O-300 – O-306 |

## Business Goal

In an emergency anyone on site finds who to call and where to go within seconds, with or without a signal, and afterwards nobody can rewrite what happened.

## User Story

As a **Worker**, I want the emergency numbers and assembly points on my phone even without a signal, so that I know what to do.

## Description

### Emergency tab

In this order: **Call** (external services, then the site team), **Assembly points**, **Plan** (revision, approval date, warning when there is none or its review is overdue), **Drills** (next due, last held), **Equipment** (US-108), **Response logs** (only for holders of `.responses.view`). An ongoing response shows a banner to those holders: "Response in progress: RMX-02-ERL-0002".

### Visibility (T-151)

`emergencyAccess(principal, project, granted)` → `{ view, responses, record, manage, approve }`, used by every route, the job, the action source and notification recipients (T-41).

- Contacts, the approved plan, equipment and drills: `.view`. Workers are included.
- Draft and submitted plan revisions: `.manage` and `.approve`.
- Response logs: `.responses.view` (O-306).
- Planned and cancelled drills: `.record` and `.manage`; Workers see held and closed drills. An **unannounced** drill isn't shown to anyone else before it is held, in lists, counts, timeline or notifications.

### Offline pack (T-149)

`project-emergency`: contacts, assembly points, nearest hospital and the approved plan's text. No drafts, drills, responses or files. Refreshed and removed with the project pack (T-72); the 7-day limit of O-118 applies to captures, not to this page: the pack stays readable as long as the profile is on the device, with "Saved on 30 Dec, 14:05" and a warning after 7 days. Signing out removes it.

The page `<slug>/emergency` opens from the offline page and from the project tab when there is no connection. With several projects the user picks one.

### Daily job `emergency.due` (T-151, O-305)

Per company after midnight in its time zone, for projects that accept records or are On Hold:

| Notice                          | Once per                                | To                    |
| ------------------------------- | --------------------------------------- | --------------------- |
| `emergency.drill_due`           | drill type and due date, 14 days before | `.manage`             |
| `emergency.drill_overdue`       | drill type and due date                 | `.manage`             |
| `emergency.drill_not_recorded`  | planned drill, the day after its date   | its coordinator       |
| `emergency.plan_review_due`     | plan revision, 30 days before           | `.manage`             |
| `emergency.plan_review_overdue` | plan revision                           | `.manage`, `.approve` |

A project without an approved plan gets no drill reminders; its Emergency tab says the plan is missing. One digest per person, project and type. Keys and notices are written in one batch.

### History protection (T-150)

Triggers refuse `DELETE` on `emergency_plan` (except a draft never submitted), `emergency_drill`, `emergency_drill_participant` of a closed drill, `emergency_improvement` once the record is closed, `emergency_response` and `emergency_response_entry`; every `UPDATE` of an entry; and content changes of approved plans, closed drills and closed responses. Contacts are removed with a flag.

### Module contract

`index.ts` exports the routes, the job and `EmergencyDirectory` (current plan, counts, `viewableRoute`). It registers `PlaceUsage`, and the action source `emergency` whose records are **improvements**: label "RMX-02-DRL-0004 · Improvement 2".

## Actors

Everyone on the project, emergency managers, plan approvers, the daily job.

## Preconditions

- Permissions seeded; Sprint 9 packs.

## User Flow

1. A foreman without a signal opens the app → **Emergency** → RMX-02 → taps **Call Civil defence**; the phone dials.

## Functional Requirements

The system shall:

1. Serve every emergency record for one project only.
2. Apply `emergencyAccess` everywhere, including counts.
3. Keep the pack current: a changed contact or an approved plan changes its ETag.
4. Send each notice once, only to people who can still view the record.
5. Refuse deletes and changes to closed records in SQL.
6. Refuse writes for a read-only company, while reading and the pack keep working (D-18).

## Validation Rules

Dates are calendar dates and times instants, shown in the company time zone (T-112). Paging 25, up to 100.

## Permission Rules

As the overview's table (O-304). Archived projects are read-only. On an On Hold project everything can be recorded, except raising actions (the action engine's rule).

## Database Impact

Tables listed in the overview, all with `company_id`, `project_id` and audit columns. Counters `drill` (`DRL`) and `response` (`ERL`). Indexes: contacts (`project_id`, `position`); plan (`project_id`, `status`), unique open revision per project; drills (`project_id`, `type`, `status`), (`project_id`, `planned_at`); entries (`response_id`, `happened_at`).

## API Requirements

- `GET /api/v1/projects/{projectId}/emergency` → contacts, assembly points, plan summary, next due dates, counts, `access`.
- `GET …/emergency/offline-pack` with `ETag` / `304`.
- Files: `POST`, `GET`, `DELETE` under each record.

## UI Requirements

- Call buttons are `tel:` links at least 56 px high with the name, role and number in text.
- The page never depends on colour, and works in both directions and at 200 % text size.
- A note on the tab: "This app doesn't raise the alarm. Use the site alarm and call the emergency number."

## Error Handling

| Case                              | Response                               |
| --------------------------------- | -------------------------------------- |
| No `.view`                        | `403`                                  |
| Record hidden from the caller     | `404`                                  |
| Stale version                     | `409 CONFLICT`                         |
| Write on an archived project      | `409 PROJECT_ARCHIVED`                 |
| Pack requested without permission | `403`, and the device removes its copy |

## Notifications

The five digests above; others in US-107, US-109 and US-110.

## Audit Requirements

Every write has an audit entry and a history entry. Project timeline: plan approved, drill held, drill closed, response started, response closed (the last two only for `.responses.view` holders).

## Acceptance Criteria

- Doc 28 rule 1: every emergency record belongs to one project.
- Doc 28 rule 4: no history row can be deleted, by route or in SQL.
- With the server stopped, contacts, assembly points and the approved plan open on the phone.
- A user removed from the project loses the pack at the next connection.
- An unannounced drill is visible to nobody without `.record` or `.manage` before it is held.

## Test Scenarios

- **Positive:** overview per role; pack and `304`; new ETag after a change; job run twice sends once; two time zones.
- **Negative:** Worker opens a response log; Client reads a draft plan; hidden drill in counts and timeline; delete in SQL; another company's id; read-only company.

## Future Improvements

Offline roll call and log entries; QR poster that opens the Emergency page; calendar entries (Sprint 19); push alerts (Q-27).
