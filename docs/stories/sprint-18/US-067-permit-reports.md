# US-067 — Permit Reports

| Field    | Value                                                         |
| -------- | ------------------------------------------------------------- |
| Epic     | Epic 10 — Reports & Dashboard (Doc 14)                        |
| Priority | Must                                                          |
| Status   | Approved                                                      |
| Sources  | Doc 12 §15; Doc 30; T-107; T-164 – T-166, T-174; O-335, O-349 |

## Business Goal

The company can show which high-risk work was permitted, by whom, and whether permits were closed properly.

## User Story

As a **Safety Officer**, I want a permit register for any period, so that I can answer an auditor in minutes.

## Description

### Permit summary (`permits.summary`)

Covers permits **submitted** in the period. Drafts are never included.

| Block                 | Content                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Figures               | Submitted, approved, rejected, cancelled, closed, **expired without closure**, suspended at least once, extended |
| Charts                | By category; submitted per month                                                                                 |
| Table: by category    | Submitted, approved, rejected, expired without closure, suspensions                                              |
| Table: by project     | The same, for several projects                                                                                   |
| Table: approval steps | Step name, decisions, median and longest waiting time, changes requested, rejected                               |

**Approval performance** is shown **by step, not by person**. Waiting time runs from the moment a step's turn came to its decision. The median is used because one forgotten permit would distort an average.

### Permit register (`permits.register`)

One row per permit **valid on any day of the period**: reference, category, template, work, place, start, end, requester, person in charge, contractor, status, activated, closed. A quick choice: **In force now**, **Expired without closure**, **All**.

Status follows T-107: a permit past its end is Expired at that moment, even before the job has run.

### One permit (`permits.record`, PDF)

From an **approved, active, closed or expired** permit's page: details and fields, crew, linked risk assessments with revision, checks and readings, approvals with conditions and time, extensions, suspensions, closure. It says on every page: "Copy made on {date and time}. Check the current status in the app." A suspended or cancelled permit says so on every page.

### Filters

Projects, period, category, template, place (with one project), status.

## Actors

Holders of `projects.reports.create` with `projects.permits.view`.

## Preconditions

- PLT-45.

## User Flow

1. Reports → Permit register → last 30 days → Hot work → **Excel**.

## Functional Requirements

The system shall:

1. Use the visibility rule of the permit list.
2. Count rejected and cancelled permits on their own lines only.
3. Count a permit once in the period, however many rounds of approval it had. Step times use every round.
4. Give times in the company time zone, with date and hour.

## Validation Rules

As PLT-45.

## Permission Rules

As PLT-45. Crew names are printed only in the PDF of one permit.

## Database Impact

None expected; an index on `submitted_at` if the speed test needs it.

## API Requirements

`GET /reports/permits.summary/preview`, `…/permits.register/preview`; `POST /report-runs`.

## UI Requirements

- "Expired without closure" has an icon and words, not only a colour.
- The PDF button on the permit is separate from the present print function, which it replaces if the spike passes.

## Error Handling

As PLT-45. PDF of a draft or pending permit: `409 REPORT_RECORD_DRAFT`.

## Notifications

As PLT-45.

## Audit Requirements

As PLT-45.

## Acceptance Criteria

- The six reports of Doc 12 §15 can be read from these two.
- "In force now" equals the board of the permit page at the same moment.
- The PDF can't be mistaken for the live permit.

## Test Scenarios

- **Positive:** two approval rounds; extended; suspended and resumed; valid over a month boundary; still active.
- **Negative:** someone else's draft; a cancelled permit; end passed one minute ago; a template with no approval steps left.

## Future Improvements

QR code on the PDF that opens the live permit; reasons for rejection by group.
