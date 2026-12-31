# US-073 — Due Date Reminders

| Field    | Value                                                                                   |
| -------- | --------------------------------------------------------------------------------------- |
| Epic     | Epic 11 — Notifications (Doc 14); Doc 31 "Reminder System"                              |
| Priority | Must                                                                                    |
| Status   | Done (accepted 2026-12-31)                                                              |
| Sources  | Doc 31; PLT-09; US-017 "Future"; US-097; O-109, O-150, O-175, O-279, O-305; T-26; O-378 |

## Business Goal

Nobody misses a deadline because the platform didn't say anything.

## User Story

As an **Inspector**, I want to hear the day before about an inspection planned for tomorrow, so that I can prepare it.

## Description

### What exists

| Doc 31 asks for          | Today                                                                    | Since     |
| ------------------------ | ------------------------------------------------------------------------ | --------- |
| Action due date          | Due tomorrow, first day overdue, daily digest                            | Sprint 8  |
| Inspection schedule      | First day overdue; review waiting. **Nothing before the day**            | Sprint 10 |
| Equipment inspection due | Before the date by schedule, and overdue                                 | Sprint 15 |
| —                        | Investigations overdue, risk assessment reviews, drills, emergency plans | 11 – 16   |

### What is added (O-378)

| Type                          | When                                                                | To                                                                            |
| ----------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `inspection.planned_tomorrow` | The day before the planned date, not yet submitted                  | The inspector                                                                 |
| `toolbox_talk.tomorrow`       | The day before the talk, still a draft                              | The conductor                                                                 |
| `project.end_date_passed`     | The day after the expected completion date, and again after 30 days | Holders of `projects.edit` with a role on the project, else company-wide ones |

The project reminder is for projects that are Mobilization, Active or On Hold. It asks: "Change the date, or set the project to Completed."

All belong to the category **Reminders**, so they reach the daily summary (US-072).

## Actors

The daily job; the recipients in the table.

## Preconditions

The company is in operation (T-179). The recipient is active and may open the record.

## User Flow

1. Monday morning: "Inspection RMX-02 · Scaffold weekly is planned for tomorrow" → opens it.

## Functional Requirements

The system shall:

1. Work with the day in the company's time zone.
2. Send each reminder once per record, person and date, with reminder keys (T-26). A moved date reminds again.
3. Leave out what was planned or assigned for tomorrow **on the same day**: the person has just been told.
4. Send a missed one-day-before reminder only while the date hasn't come.
5. Not remind about records of archived projects.

## Validation Rules

None.

## Permission Rules

Access is checked for every recipient.

## Database Impact

None. Existing indexes on planned dates are used; `projects.due` reads by expected end date, which is a short list.

## API Requirements

None.

## UI Requirements

Sentences in both languages, in the shared source.

## Error Handling

One company that fails doesn't stop the others (PLT-09).

## Notifications

As the table.

## Audit Requirements

None: `reminder_log` keeps what was sent.

## Acceptance Criteria

- An inspection planned for Tuesday reminds its inspector on Monday, once, also when the job runs twice.
- Moved to Thursday, it reminds again on Wednesday.
- A project whose end date passed yesterday reminds its Project Manager today.
- Changing the date stops the second reminder.

## Test Scenarios

- **Positive:** each type; a time zone ahead of and behind UTC; a job that missed a day.
- **Negative:** cancelled and submitted inspection; talk already held; suspended inspector; person without access; suspended company.

## Future Improvements

Company-set number of days; reminders on working days only.
