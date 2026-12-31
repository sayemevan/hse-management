# US-118 — Calendar

| Field    | Value                                                                                       |
| -------- | ------------------------------------------------------------------------------------------- |
| Epic     | Doc 31 — Epic 16 "Calendar" (new story, O-353)                                              |
| Priority | Should                                                                                      |
| Status   | Done (accepted 2026-12-31)                                                                  |
| Sources  | Doc 01 §7, Doc 31; US-013; US-097, US-109; T-158, T-171, T-187 – T-189; O-380 – O-383, Q-30 |

## Business Goal

People plan the week with one page: what is planned, what ends, what runs out.

## User Story

As a **Safety Officer**, I want to see inspections, permits, talks and deadlines on a calendar, so that I notice a full day before it comes.

## Description

`/calendar` with **Day**, **Week** and **Month**, and a switch **Mine / All my projects**.

### What it shows (O-380)

| Type                                 | On which day                                | Left out                                     | "Mine" means                                 |
| ------------------------------------ | ------------------------------------------- | -------------------------------------------- | -------------------------------------------- |
| Inspections                          | Planned day; without one, the day inspected | Cancelled                                    | I'm the inspector                            |
| Permits                              | Every day from start to end                 | Drafts, rejected, cancelled                  | Requester or person in charge                |
| Risk assessments                     | Review date of the approved revision        | Drafts, superseded                           | Owner                                        |
| Toolbox talks                        | Day and time of the talk                    | Cancelled; drafts as in their list           | Conductor                                    |
| Emergency drills                     | Planned time; after it, the time held       | Cancelled; unannounced ones as in their list | Coordinator                                  |
| Actions                              | Due date                                    | Verified, closed, voided                     | Owner or collaborator                        |
| Investigations                       | Due date                                    | Finished                                     | Lead                                         |
| Training and certificates of workers | Expiry date                                 | Voided, replaced, people who aren't active   | My own record                                |
| Equipment inspections                | Next due date                               | Stopped schedules, retired equipment         | —: equipment has no owner                    |
| Equipment certificates               | Expiry date                                 | Voided, replaced                             | —                                            |
| Documents                            | Expiry date (US-074)                        | Deleted                                      | Uploader of the present version, or follower |
| Projects and emergency plans         | Expected completion; plan review date       | Archived projects, old plan revisions        | —                                            |

Medical checks and personal documents appear only for holders of `workforce.personal.view`, as "Medical check expires", never with details.

### Engine (T-187, T-188)

A module registers a calendar source:

| Part      | Meaning                                                                     |
| --------- | --------------------------------------------------------------------------- |
| `type`    | One line of the table above                                                 |
| `days`    | Statement: number of entries per day in a period                            |
| `entries` | Statement: the entries of a period, with day, time, title, reference, state |

Both use the visibility condition of the module's own list and the same extra condition for the calendar. All statements go in one batch. If one source fails, the others are shown and the missing one is named, as on the dashboard. "Next 7 days" on the project dashboard (US-065) uses these conditions too, so both always agree.

### Hijri dates (O-382)

When the company switches them on, each day has a small second date from the Umm al-Qura calendar, made by the platform's built-in date functions. Display only.

## Actors

Every signed-in company user.

## Preconditions

Online.

## User Flow

1. On the phone: **Calendar** → this week as a list, today first → "Tue 5 Jan: 2 inspections, 1 talk 07:00".
2. **All my projects** → **Month** → 5 January shows 9 → tap → the day.
3. Tap "Scaffold weekly" → the inspection.
4. The inspection is moved to 7 January. Back on the calendar it stands on the 7th.

## Functional Requirements

The system shall:

1. Show Day, Week and Month for any date from 5 years back to 5 years ahead, with **Today**.
2. Start the week on the company's first day and mark non-working days.
3. Cut days in the company's time zone (T-189). A permit from 22:00 to 02:00 stands on both days.
4. Filter by type and project. View, date and filters stand in the address, so **Back** returns to the same place.
5. Count per day in the month view, and list entries in the day and week view, 100 per page.
6. Order a day: entries for the whole day first by type, then by time.
7. Mark states in words: Overdue, Done, Expired.
8. Leave out archived projects.
9. Show nothing the reader can't find in the module's list, also not in a number.
10. Load again when the reader comes back after 5 minutes, as the dashboard does.

## Validation Rules

| Field         | Rule                                                         | Message                 |
| ------------- | ------------------------------------------------------------ | ----------------------- |
| Period        | `days`: at most 42 days; `entries`: at most 7 days           | `422 VALIDATION_FAILED` |
| Type, project | Known type; a project the reader can't view gives no entries | —                       |

## Permission Rules

No new permission: each source follows its module. A person without any project sees their own entries.

## Database Impact

No calendar table. `company_settings.show_hijri_dates` (off). Indexes are added only where the speed test shows a need.

## API Requirements

- `GET /calendar/days?from=&to=&scope=mine|projects&type=&project=` → `{ days: [{ date, counts: { [type]: n } }], unavailable }`.
- `GET /calendar/entries?from=&to=&scope=&type=&project=&page=` → `{ items: [{ type, date, startsAt, endsAt, reference, title, state, project, href }], more, unavailable }`.

## UI Requirements

- **Phone:** the week is a list by day; the month is a grid of numbers with the chosen day's entries below it. No sideways scrolling at 375 px.
- **From 1024 px:** month as a grid with up to 3 lines per day and "+6 more"; week in 7 columns.
- Type by icon and word. Colour is only an addition.
- Arabic: the grid runs from right to left.
- Keyboard: arrow keys move between days, Enter opens the day. Each day has a text for screen readers: "Tuesday 5 January, 9 entries".
- Hijri date in the reader's language, smaller, never alone.
- Links on the home screen (**Work**) and on the project page, which opens the calendar with that project.

## Error Handling

| Case             | Shown                                                            |
| ---------------- | ---------------------------------------------------------------- |
| One source fails | "Permits couldn't be loaded." with **Try again**; the rest stays |
| Offline          | "The calendar needs a connection."                               |

## Notifications

None. Reminders are US-073 and US-074.

## Audit Requirements

None: reading only. `company.settings.updated` contains the Hijri setting.

## Acceptance Criteria

- An entry moves as soon as the record's date is changed; a cancelled one disappears.
- For each of the 13 roles, the entries of a week equal the records in the module lists with the same dates.
- The number on a day equals the entries of that day.
- An unannounced drill is visible only to those who see it in the list.
- 1 Ramadan and other known Hijri dates of 2026 and 2027 are right in the Umm al-Qura calendar.
- With 50 projects and 10,000 records of each main type, a month answers in under 1 second.

## Test Scenarios

- **Positive:** each type; both scopes; week start on Saturday, Sunday and Monday; permit over midnight and over a month's end; a day with 150 entries; daylight saving; both languages.
- **Negative:** each hidden record type; lost access; another company's project; one failing source; 43 days; no projects at all.

## Future Improvements

Planning an inspection from a day; moving entries; calendar subscription with a personal, revocable address; public holidays.
