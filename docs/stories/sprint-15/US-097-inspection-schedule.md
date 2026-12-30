# US-097 — Inspection Schedule

| Field    | Value                                                                                                                             |
| -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 10 — Equipment Inspection (Doc 25 "Inspection Schedule"; numbered per O-263)                                                 |
| Priority | Must                                                                                                                              |
| Status   | Approved                                                                                                                          |
| Sources  | Doc 25 "Inspection Schedule", "Schedule Inspection"; Doc 31 "Equipment Inspection Due"; T-133, T-137; O-268, O-273 – O-275, O-279 |

## Business Goal

Regular inspections happen on time because the system knows when each one is due, not because someone remembers.

## User Story

As a **Safety Officer**, I want each machine to have its inspection intervals, so that I see what is due this week and what was missed.

## Description

### A schedule

`projects.equipment.manage` holders keep up to **5** per item, one per template:

| Field          | Rule                                                                              |
| -------------- | --------------------------------------------------------------------------------- |
| Template       | Active and published                                                              |
| Interval       | 1–365 **days** or 1–60 **months**                                                 |
| First due date | Today by default; up to one interval ahead                                        |
| Notice         | 0–30 days, shorter than the interval; default 7, or 0 for intervals under 14 days |

### How the date moves (T-133)

When an inspection of the item on that template is **approved** and its verdict isn't `unsafe`:

- `last_done_on` = the later of the current value and the inspection's date;
- `next_due_on` = `last_done_on` + interval. Months keep the day, or use the last day of a shorter month.

An unsafe inspection doesn't move the date: the re-inspection does. An older inspection synced late changes nothing. Any version of the template counts. Changing the interval recalculates from `last_done_on`, or keeps the first due date if it was never done.

### States

`equipmentDueState(nextDueOn, noticeDays, today)`: **OK**, **Due soon** (within the notice, or due today), **Overdue** (after the date). While an inspection for it is open, the row also shows "In progress" or "Waiting for review" with a link, and the state stays.

### What it doesn't do

It creates no inspections (O-274) and never makes equipment Unavailable (O-275). It runs while the item is on no project (O-268) and stops when the item is retired.

If the template is retired, the schedule shows "Template retired — choose another", sends no more notices, and keeps its history.

## Actors

Equipment managers, inspectors, the daily job.

## Preconditions

- The item isn't retired.

## User Flow

1. `CR-07` → Schedules → **Add** → Lifting equipment inspection, every 1 month, first due 5 January.
2. On 29 December the digest says "1 item on RMX-02 is due for inspection".
3. Inspected on 3 January, approved on 4 January → next due 3 February.

## Functional Requirements

The system shall:

1. Add, change and stop schedules.
2. Move the date only as described, in the approval's batch.
3. Show the state on the item, the tab and the counts.
4. Offer **Start** and **Plan** on every due row.
5. Send each notice once per due date.

## Validation Rules

As the table; one active schedule per template and item.

## Permission Rules

`projects.equipment.manage` to change, `.view` to read.

## Database Impact

`equipment_schedule`: `template_id`, `interval_unit`, `interval_count`, `notice_days`, `first_due_on`, `last_done_on`, `last_inspection_id`, `next_due_on`, `active`, `stopped_at/by`, `version`. Unique (`equipment_id`, `template_id`) where active.

## API Requirements

- `POST /api/v1/projects/{projectId}/equipment/{id}/schedules`, `PATCH …/schedules/{scheduleId}` (`version`), `POST …/schedules/{scheduleId}/stop`.

## UI Requirements

- Row: template, "Every month", "Due in 5 days" or "Overdue by 2 days" in words with an icon, last done.
- Interval as a number and a unit; common choices as chips (daily, weekly, monthly, 3 months, 6 months, yearly).

## Error Handling

| Case                                 | Response                        |
| ------------------------------------ | ------------------------------- |
| Template already scheduled           | `409 EQUIPMENT_SCHEDULE_EXISTS` |
| Sixth schedule                       | `409 EQUIPMENT_LIMIT`           |
| Retired template                     | `409 TEMPLATE_RETIRED`          |
| Notice not shorter than the interval | `422 VALIDATION_FAILED`         |

## Notifications

`equipment.inspection_due`, `equipment.inspection_overdue` (digests, PLT-40).

## Audit Requirements

`equipment.schedule_added`, `.schedule_changed`, `.schedule_stopped`, `.inspection_completed` (old and new date, inspection).

## Acceptance Criteria

- An approved safe inspection moves the date from the day it was carried out.
- An unsafe or cancelled inspection doesn't move it.
- An inspection synced late with an earlier date never moves it back.
- Each due date produces at most one "due" and one "overdue" notice.

## Test Scenarios

- **Positive:** days and months; 31 January + 1 month, also in a leap year; approval days after the inspection; changed interval; follow-up inspection counts; first due today.
- **Negative:** duplicate template; retired template; unsafe result; late sync; notices for a retired or unassigned item.

## Future Improvements

Engine-hour intervals; a default inspector per schedule with automatic planning; working-day calendars; calendar view (Sprint 19).
