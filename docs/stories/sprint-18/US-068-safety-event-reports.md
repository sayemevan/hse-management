# US-068 — Safety Event Reports

| Field    | Value                                                                                  |
| -------- | -------------------------------------------------------------------------------------- |
| Epic     | Epic 10 — Reports & Dashboard (Doc 14)                                                 |
| Priority | Must                                                                                   |
| Status   | Approved                                                                               |
| Sources  | Doc 11 §16; Doc 08 §16; Doc 30; T-93; T-164 – T-166, T-174; O-335, O-338, O-339, O-349 |

## Business Goal

The company learns from what happens: what, where, why, and whether it is getting better.

## User Story

As an **HSE Director**, I want the month's events with causes and trends, so that the management meeting decides on facts.

## Description

### Safety event summary (`safety_events.summary`)

Covers events that **occurred** in the period. Voided events are left out.

| Block              | Content                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| Figures            | Total, hazards, near misses, incidents, open, closed, Critical and High, reported late, overdue investigations |
| Charts (3)         | Per month by family; by severity; root causes by group (10 highest)                                            |
| Table: by type     | Total, by severity, open                                                                                       |
| Table: by category | Total. An event with two categories counts in both; the table says so                                          |
| Table: by project  | Total by family, Critical and High, open, overdue investigations, average days to close                        |
| Table: causes      | Immediate and root causes by group, from **completed** investigations                                          |

The severity is the reviewed one, or the reported one until the review; the report says how many aren't reviewed yet.

**Reading the numbers.** The preview and the PDF print one sentence: more reported hazards and near misses can mean better reporting, not worse safety. There is no overall score and no ranking of projects (O-338).

### Safety event register (`safety_events.register`)

Reference, occurred, type, title, place, severity, risk band, status, investigation due, closed, number of open actions.

### One event (`safety_events.record`, PDF)

From an event's page once it is **reviewed**: description, place, classification, immediate action, photos that aren't sensitive (up to 8), causes, recommendations with actions, lessons learned, closure.

**Never printed**, whoever asks: injured people, injuries, treatment, days lost, witnesses, statements, sensitive files (O-339). The PDF says "People and medical details are left out" when the event has any.

### Filters

Projects, period, family, type, severity, status, environmental, place (with one project).

## Actors

Holders of `projects.reports.create` with `projects.safety_events.view`.

## Preconditions

- PLT-45.

## User Flow

1. Reports → Safety event summary → last month, all projects → **PDF** → used in the meeting.

## Functional Requirements

The system shall:

1. Use the visibility rule of the event list.
2. Read no table with people, injuries, witnesses or sensitive files for any report, except to know whether the sentence above is needed.
3. Assign an event to the month it occurred in the company time zone, not the month it was reported.
4. Show months without events as zero.

## Validation Rules

As PLT-45.

## Permission Rules

As PLT-45. `projects.safety_events.sensitive.view` changes nothing here.

## Database Impact

None expected; an index on `occurred_at` if the speed test needs it.

## API Requirements

`GET /reports/safety_events.summary/preview`, `…/safety_events.register/preview`; `POST /report-runs`.

## UI Requirements

- Family and severity have words and patterns, not only colours.

## Error Handling

As PLT-45. PDF of an event not yet reviewed: `409 REPORT_RECORD_DRAFT`.

## Notifications

As PLT-45.

## Audit Requirements

As PLT-45. The PDF of one event is also in its history.

## Acceptance Criteria

- The seven reports of Doc 11 §16 can be read from the summary.
- The sensitive data test of the overview passes.
- An event that occurred on 28 February and was reported on 2 March is in February.

## Test Scenarios

- **Positive:** two categories; severity changed at review; event closed later than the period; environmental only.
- **Negative:** voided; a reporter without `.view`; injury text in the injury fields; 13 months between the dates.

## Future Improvements

Rates per hours worked; near misses compared with incidents; forms for authorities.

**Known limit:** a reporter can type a person's name into the title or description. Reports print these texts as written, as the event list does today.
