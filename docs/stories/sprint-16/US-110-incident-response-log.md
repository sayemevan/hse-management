# US-110 — Incident Response Log

| Field    | Value                                                                                                                                          |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 13 — Emergency Management (Doc 28, story added per O-285)                                                                                 |
| Priority | Must                                                                                                                                           |
| Status   | Approved                                                                                                                                       |
| Sources  | Doc 28 "Incident Response Log", rules 1, 4, "Final Principle"; Sprint 11 (safety events); T-92, T-93, T-148, T-150; O-300, O-303, O-305, O-306 |

## Business Goal

After a real emergency the company can show, minute by minute, what was done and by whom, and learn from it.

## User Story

As a **Supervisor**, I want to note each step of an emergency with its time, so that nobody has to rebuild the story from memory.

## Description

A response log records **how the site responded**. What happened, who was hurt and why stay in the **safety event**; the two are linked.

### Workflow (T-148)

| Transition | From | To     | Actor     | Guards                        |
| ---------- | ---- | ------ | --------- | ----------------------------- |
| `start`    | —    | Open   | `.record` | Start time up to 30 days back |
| `close`    | Open | Closed | `.manage` | `responseReadiness` empty     |

A log started by mistake is closed as **"False alarm or started in error"** with a reason (5–500); then the other parts aren't required. Number `{project code}-ERL-{0001}`. **Closed is final and read-only.** Later information goes into the safety event.

### Starting

As little as possible: **type** (Fire, Medical, Spill, Collapse, Rescue, Severe weather, Other) and title (3–120). Start time (now) and place can be changed afterwards. The screen says first: **"Raise the alarm and call the emergency number before you write here."**, with the external contacts of US-106 as call buttons.

### Log entries (append-only, T-150)

Time (now by default, not in the future, not before the start), text (1–1,000) and a kind: **Alarm raised, Service called, Service arrived, Evacuation started, All accounted for, Area made safe, Site reopened, Note**. The first seven are one-tap buttons that need no text.

- Entries are ordered by their time. An entry written more than 15 minutes later shows "Written at 11:40".
- An entry can't be changed or deleted. **Correct** adds a new entry that points to the wrong one; the first is shown struck through with "Corrected", never hidden.
- Several people can write at the same time; the page refreshes every 20 seconds while it is open.

### Summary (to close)

| Field               | Rule                                                              |
| ------------------- | ----------------------------------------------------------------- |
| Ended at            | Required, after the start                                         |
| Services that came  | Any of the external service kinds, or None                        |
| People evacuated    | Number, optional; everyone accounted for: Yes, No, Not needed     |
| Plan followed       | Yes, Partly, No, There was no plan; a note is required unless Yes |
| Outcome             | Required, 10–4,000                                                |
| Lessons learned     | Optional, 4,000                                                   |
| Linked safety event | Required, or "No safety event" with a reason (5–500)              |
| Improvements        | 0–20, as US-109; each with an action or a reason                  |
| Files               | Up to 20                                                          |

The log stores the plan revision in force at the start time (US-107).

### Link to a safety event

Pick an event of the same project that the user may view, or **Report the event** which opens the report form with place, time and type family filled in. The safety event page shows "Response log RMX-02-ERL-0002" to readers of both. A reader who may not view the event sees only "Linked to a safety event".

## Actors

`.record` holders (start, write), `.manage` (close), `.responses.view` holders (read).

## Preconditions

- The project isn't Closed or Archived.

## User Flow

1. 10:52, a fire in the cable store. The alarm is raised and Civil defence called.
2. 10:55, the Supervisor: **Emergency → Start response log** → Fire, "Fire in cable store" → taps **Alarm raised** (sets 10:52), **Service called** (10:53), **Evacuation started**.
3. Two others add entries. 11:20 **All accounted for**, 12:40 **Site reopened**.
4. Next day: summary, link to RMX-02-EVT-0024, improvement "Move cable store away from welding bay" with an action → the HSE Manager closes the log.

## Functional Requirements

The system shall:

1. Start a log with two fields and notify at once (O-305).
2. Accept entries from any `.record` holder while Open, with the event time and the server time.
3. Refuse every change and delete of an entry, by route and in SQL.
4. Refuse to close while `responseReadiness` lists parts.
5. Store the plan revision in force at the start.
6. Hide logs from readers without `.responses.view`, including counts, timeline and notifications.

## Validation Rules

As the tables. Up to 500 entries per log. The linked event belongs to the same project; one log links to one event, an event can have several logs.

## Permission Rules

`projects.emergency.record`, `.manage`, `.responses.view` (O-306). The person who started a log always sees it. The summary can be edited by `.record` holders while Open.

## Database Impact

`emergency_response` (with `safety_event_id`, `plan_revision_id`, `close_kind`, `version`), `emergency_response_entry` (`happened_at`, `created_at`, `kind`, `text`, `corrects_id`), `emergency_improvement`, `emergency_file`. Triggers: no `UPDATE` or `DELETE` on entries, no insert on a closed log.

## API Requirements

- `GET`, `POST /api/v1/projects/{projectId}/emergency/responses`; `GET`, `PATCH …/{id}`.
- `GET …/{id}/entries?after=`, `POST …/{id}/entries` with a client-made id, so a repeated tap or retry adds one entry.
- `POST …/{id}/transitions`; improvements and files as US-109.

## UI Requirements

- While Open: the call buttons, the seven one-tap buttons (at least 56 px), a text field and the newest entries, all on the first screen of a phone.
- A failed send keeps the text on the page and says "Not saved. Try again."
- A hint under the text field: "Don't write names of injured people here. Record them in the safety event."
- Times in `<bdi dir="ltr">`, with the zone when the reader's differs (T-112).

## Error Handling

| Case                     | Response                              |
| ------------------------ | ------------------------------------- |
| Write on a closed log    | `409 RESPONSE_CLOSED`                 |
| Close with parts missing | `422 RESPONSE_INCOMPLETE` (the parts) |
| Entry in the future      | `422 VALIDATION_FAILED`               |
| Event of another project | `422 VALIDATION_FAILED`               |

## Notifications

`emergency.response_started` (marked urgent; `.manage` holders of the project, HSE Directors and HSE Managers, except the starter) and `emergency.response_closed` (the same people and the starter). In-app only, so it doesn't replace a phone call (O-61).

## Audit Requirements

`emergency_response.started`, `.entry_added`, `.entry_corrected`, `.updated`, `.event_linked`, `.improvement_added`, `.improvement_answered`, `.closed`.

## Acceptance Criteria

- Doc 28 rule 4: entries and logs can't be changed after the fact or deleted, by route or in SQL.
- A log can be started with two fields in two taps from the Emergency tab.
- A log can't be closed without a linked safety event or a reason.
- A Worker or Client can't see that a log exists.
- Two people writing at the same time lose no entry.

## Test Scenarios

- **Positive:** full flow; late entry; correction; retry with the same id; false alarm; plan revision approved in between; report the event from the log.
- **Negative:** entry before the start; entry on a closed log; update in SQL; hidden event's title; Foreman closes; read-only company; archived project.

## Future Improvements

Offline entries; push alerts (Q-27); roll call shared with US-109; a response report in PDF (Sprint 18).
