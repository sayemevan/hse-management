# US-113 — Action Reports

| Field    | Value                                                                   |
| -------- | ----------------------------------------------------------------------- |
| Epic     | Epic 10 — Reports & Dashboard (new, O-328)                              |
| Priority | Must                                                                    |
| Status   | Approved                                                                |
| Sources  | Doc 13 §15; Doc 30 "Action Reports"; T-164 – T-166, T-174; O-335, O-337 |

## Business Goal

Management sees whether corrective actions are finished on time, and where they stay behind.

## User Story

As an **HSE Manager**, I want to know how fast actions are closed and what is late, so that I can help before it becomes a habit.

## Description

### Action performance (`actions.summary`)

| Block              | Counts                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------- |
| Figures, period    | Raised, completed, closed, **completed on time**, **average closure time**, sent back at least once      |
| Figures, now       | Open, overdue, waiting for verification. Printed as "at {time}", because they don't belong to the period |
| Charts             | Raised and closed per month; overdue now by priority                                                     |
| Table: by source   | Inspections, safety events, risk assessments and so on: raised, closed, overdue now                      |
| Table: by project  | The same plus average closure time, for several projects                                                 |
| Table: by priority | Raised, completed on time, average closure time                                                          |
| Table: by owner    | Open now, overdue now, completed in the period, on time. Only with `projects.actions.manage` (O-337)     |

**Definitions**, printed under the figures:

- **Completed on time** = actions completed in the period on or before their due date ÷ actions completed in the period. The stored `completed_on_time` value is used, so a due date moved later doesn't rewrite history.
- **Average closure time** = mean number of days from raised to closed, for actions **closed** in the period.

Voided actions are left out.

### Action register (`actions.register`)

Reference, title, type, priority, source, owner, due, days overdue, status, completed, closed. A quick choice: **Open**, **Overdue**, **Closed in the period**, **All raised in the period**.

### Filters

Projects, period, priority, type, source, owner, place (with one project).

## Actors

Holders of `projects.reports.create` with `projects.actions.view`.

## Preconditions

- PLT-45.

## User Flow

1. Reports → Action register → Overdue, all projects → **Excel** → sent to the owners' managers.

## Functional Requirements

The system shall:

1. Use the visibility rule of the action list. Own actions seen without `.view` don't make a report possible.
2. Never mix figures of the period with figures of now in one table column without naming them.
3. Name an owner who has left the company as they were called, marked "no longer active".

## Validation Rules

As PLT-45. **Open** and **Overdue** in the register ignore the period, and the page says so.

## Permission Rules

As PLT-45; the owner table as O-337. The owner column of the register is visible to every reader, as in the list today.

## Database Impact

None expected.

## API Requirements

`GET /reports/actions.summary/preview`, `…/actions.register/preview`; `POST /report-runs`.

## UI Requirements

- The owner table is in alphabetical order, not by performance.

## Error Handling

As PLT-45.

## Notifications

As PLT-45.

## Audit Requirements

As PLT-45.

## Acceptance Criteria

- The eight reports of Doc 13 §15 can be read from these two.
- "Overdue now" equals the overdue tile of the dashboard at the same moment.

## Test Scenarios

- **Positive:** raised in one month and closed in another; sent back and completed again; source records of each module.
- **Negative:** voided; no completed actions ("—", not 0 %); a Safety Officer with `.manage` in one of two projects.

## Future Improvements

Scheduled delivery (Q-34); how long actions wait for verification.
