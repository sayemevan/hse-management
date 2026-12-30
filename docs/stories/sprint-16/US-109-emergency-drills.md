# US-109 — Emergency Drills

| Field    | Value                                                                                                                                                                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 13 — Emergency Management (Doc 28, story added per O-285)                                                                                                          |
| Priority | Must                                                                                                                                                                    |
| Status   | Approved                                                                                                                                                                |
| Sources  | Doc 28 "Fire Drill Records", "Evacuation Drill Records", "User Flow", rules 1, 2, 4; US-087 (attendance); T-57, T-148, T-150; O-237 – O-239, O-300, O-301, O-303, O-305 |

## Business Goal

Drills happen on time, the record shows who took part and how it went, and each weakness found leads to an improvement.

## User Story

As a **Safety Officer**, I want to plan a drill, take the roll call and record what went wrong, so that the next evacuation is faster and safer.

## Description

### Workflow (T-148)

| Transition | From    | To      | Actor                  | Guards                                             |
| ---------- | ------- | ------- | ---------------------- | -------------------------------------------------- |
| `plan`     | —       | Planned | `.manage`              | Date up to 12 months ahead                         |
| `hold`     | Planned | Held    | coordinator, `.manage` | Start time given, not in the future                |
| `record`   | —       | Held    | `.record`              | A drill not planned in the app; up to 30 days back |
| `close`    | Held    | Closed  | `.manage`              | `drillReadiness` empty                             |
| `cancel`   | Planned | (flag)  | `.manage`              | Reason 5–500                                       |

**Closed is final and read-only.** Number `{project code}-DRL-{0001}`.

### Planning

Type (O-300), title (3–120), scenario of the approved plan (optional), date and time, place, assembly points used, **coordinator** (a project user with `.record`), up to 5 **observers**, **announced** or **unannounced** (hidden until held, PLT-42), objectives (optional, 1,000).

### Participants (Doc 28 rule 2)

As the toolbox talk register, while Held:

- **Load project crew** by the drill's date, optionally by employer or job position (O-237); search the workforce; project users; visitors by name.
- **Headcount row**: group name (2–120) and number (1–1,000), up to 20 rows, when names can't be taken.
- Result per person: **Took part**, **Missing at roll call** or **Excused**, with an optional note (200). Loaded people start as **Not marked**. "Mark the rest as Took part" helps with large crews.
- Up to 500 named people. "Missing at roll call" should have a note saying how the person was found; the page asks for it and readiness requires it.

### Results

| Field                           | Rule                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| Alarm raised, all accounted for | Times; the evacuation time is worked out from them. Required for Fire and Evacuation |
| Ended at                        | Required                                                                             |
| Alarm heard everywhere          | Yes, No, Not tested                                                                  |
| Escape routes clear             | Yes, No, Not tested                                                                  |
| Equipment worked                | Yes, No, Not used                                                                    |
| Overall result                  | Required: Satisfactory, Needs improvement, Unsatisfactory                            |
| What went well, what didn't     | At least one of them, up to 4,000 each                                               |
| Files                           | Up to 20 photos or documents                                                         |

### Improvements (Doc 28 "Assign Improvements")

0–20 per drill: text (5–1,000), then **one** of:

- **Raise action** (`projects.actions.create`): source `emergency`, "RMX-02-DRL-0004 · Improvement 2"; or
- **No action needed**, with a reason (5–500).

If every action of an improvement is voided, it needs an answer again. On a closed drill this only shows a warning; the drill stays closed.

### Closing: `drillReadiness`

Missing parts are listed when: no named participant; someone is Not marked; a missing person has no note; required times or results are empty; the result is "Needs improvement" or "Unsatisfactory" and there is no improvement; an improvement has neither an action nor a reason. Actions may still be open (O-300); the closed drill keeps showing their status.

### When the next drill is due (O-301)

For Fire and Evacuation: the date of the last **closed** drill of that type plus the plan's interval, otherwise the plan's first approval plus the interval. Month ends stay in the month (O-273). A drill can be marked **"also counts as an evacuation drill"** when a Fire drill included a full evacuation. The register shows "Next fire drill due 30 Jun" or "Overdue by 12 days".

## Actors

Emergency managers, coordinators, observers, participants, readers.

## Preconditions

- The project accepts records or is On Hold. An approved plan isn't required, but the page recommends one.

## User Flow

1. **Emergency → Drills → Plan a drill** → Fire, Tuesday 10:00, unannounced, coordinator: the Safety Officer.
2. After the drill: **Record** → alarm 10:02, all accounted for 10:11 → "9 minutes".
3. **Load project crew** → 64 people → marks one Missing "In the site toilet, didn't hear the alarm" → the rest Took part; headcount "Delivery drivers: 3".
4. Result: Needs improvement. Improvement "No alarm sounder in the welfare area" → **Raise action**.
5. The HSE Manager closes it → next fire drill due in 6 months.

## Functional Requirements

The system shall:

1. Enforce the workflow with guarded updates on status and version.
2. Refuse to close without a named participant and the other readiness parts.
3. Copy each participant's name, employer and position as they were on the day.
4. Hide planned unannounced drills as in PLT-42.
5. Work out evacuation time and next due dates with shared functions.
6. Link actions to improvements and show their live status.
7. Refuse every change once closed; its actions carry on in the action engine.

## Validation Rules

As the tables. Times: alarm ≤ all accounted for ≤ ended; the drill lasts at most 24 hours. One row per person.

## Permission Rules

Plan, cancel, close: `.manage`. Hold, participants, results, improvements: the coordinator, observers with `.record`, and `.manage`. `record` without planning: `.record`. Read: `.view`. The participants' list is visible to `.record`, `.manage` and `.responses.view`; Workers and Clients see numbers, not names.

## Database Impact

`emergency_drill`, `emergency_drill_participant` (unique per member and per user in a drill), `emergency_improvement` (`owner_kind` drill or response, `seq`), `emergency_file`. Triggers per T-150. Large crews are inserted in chunks within one batch.

## API Requirements

- `GET /api/v1/projects/{projectId}/emergency/drills?type=&status=&from=&to=&cancelled=&offset=&limit=`; `POST …/drills` (plan or record); `GET`, `PATCH …/{id}`; `POST …/{id}/transitions`.
- `POST …/{id}/participants` (crew, member, user, visitor or headcount), `PATCH …/participants` (mark the rest), `PATCH`, `DELETE …/participants/{participantId}`.
- `POST …/{id}/improvements`, `PATCH`, `DELETE …/improvements/{improvementId}`, `POST …/improvements/{improvementId}/actions`.

## UI Requirements

- Roll call for one hand on a phone: large Took part and Missing buttons, search, and a counter "61 took part · 1 missing · 2 not marked" that stays visible.
- The missing count is in words with an icon.
- Readiness parts link to the field that is missing.

## Error Handling

| Case                              | Response                            |
| --------------------------------- | ----------------------------------- |
| Transition not allowed            | `409 DRILL_TRANSITION_NOT_ALLOWED`  |
| Close with parts missing          | `422 DRILL_INCOMPLETE` (the parts)  |
| Any write on a closed drill       | `409 DRILL_LOCKED`                  |
| More than 500 people or 20 groups | `409 DRILL_PARTICIPANT_LIMIT`       |
| Raising an action while On Hold   | `409 PROJECT_NOT_ACCEPTING_RECORDS` |

## Notifications

`emergency.drill_planned` (the coordinator and observers), `emergency.drill_closed` (`.manage` and the coordinator, except the actor). Reminders in PLT-42.

## Audit Requirements

`emergency_drill.planned`, `.updated`, `.held`, `.participants_changed` (counts), `.results_updated`, `.improvement_added`, `.improvement_answered`, `.closed`, `.cancelled`.

## Acceptance Criteria

- Doc 28 rule 2: a drill can't be closed without recorded participants.
- Doc 28 rule 4: held, closed and cancelled drills can't be deleted; closed ones can't be changed, by route or in SQL.
- A drill with an improvement that has no action and no reason can't be closed.
- Closing a fire drill moves the next due date; cancelling one doesn't.
- A Worker can't see an unannounced drill before it is held.

## Test Scenarios

- **Positive:** planned and unplanned; crew of 200; headcount; missing person with a note; each result; action voided afterwards; fire drill counting as evacuation; month ends.
- **Negative:** each readiness part; future start; times out of order; duplicate person; edit after closing; delete in SQL; Foreman closes; read-only company.

## Future Improvements

Offline roll call; taking the roll by QR badge; a yearly drill calendar (Sprint 19); comparing evacuation times (Sprint 18).
