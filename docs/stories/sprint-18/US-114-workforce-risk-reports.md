# US-114 — Workforce and Risk Assessment Reports

| Field    | Value                                                                    |
| -------- | ------------------------------------------------------------------------ |
| Epic     | Epic 10 — Reports & Dashboard (new, O-328)                               |
| Priority | Should                                                                   |
| Status   | Approved                                                                 |
| Sources  | Doc 09 §14, §16; Doc 30; O-86; T-101; T-164 – T-166; O-335, O-339, O-344 |

## Business Goal

The company knows whether its people are qualified and its risk assessments are up to date, before an audit asks.

## User Story

As an **HSE Manager**, I want to see whose certificates expire and which assessments are overdue for review, so that work isn't stopped by a missing paper.

## Description

### Workforce summary (`workforce.summary`, company)

As of the moment it is made; it has no period.

| Block   | Content                                                                                    |
| ------- | ------------------------------------------------------------------------------------------ |
| Figures | Total, active, on leave, suspended, added in the last 30 days, not assigned to any project |
| Chart   | By category                                                                                |
| Tables  | By project; by employer; by position (20 highest, then "Others")                           |

A person on two projects counts in both project rows and once in the total; the table says so. Archived people are left out. Nationality isn't reported.

### Certification and medical status (`workforce.compliance`, company or projects)

| Block    | Content                                                                                                                          |
| -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Figures  | Valid, expiring within 30 days, expired, by kind of record                                                                       |
| Table    | By certificate type: valid, expiring, expired                                                                                    |
| Register | Name, employee ID, employer, projects, record type, expiry date, state; expired first. Expired and expiring only, unless **All** |

**Medical records** appear only for holders of `workforce.personal.view`, as "Medical, expired on …" and never with a result or restriction (O-86, O-339). Others get the report with the sentence "Medical records aren't included".

For chosen projects it needs `projects.reports.create` and `projects.workforce.view` there, and lists people assigned to them now. For the whole company it needs `reports.workforce.create` and `workforce.view`.

### Risk assessment register (`risk_assessments.register`, projects)

The **current approved** revision of each assessment: reference, revision, title, kind, place, owner, highest risk before and after controls, approved on, review due, state (valid, review due within 30 days, past review). Figures: total, past review, review due, High and Critical remaining risk. Chart: remaining risk by band. Drafts are left out for everyone, so that a report never shows an assessment nobody approved.

Filters: projects, kind, band, review state, place (with one project).

## Actors

Holders of the permissions above.

## Preconditions

- PLT-45.

## User Flow

1. Reports → Certification and medical status → RMX-02 → expiring within 30 days → **PDF** → for the training planner.

## Functional Requirements

The system shall:

1. Use the expiry rule of the workforce directory (30 days, O-83); no second definition.
2. Leave out renewed and voided records.
3. Never contain phone numbers, contacts, identity numbers, birth dates, nationality or medical details.
4. Use the risk bands and names stored with each assessment.

## Validation Rules

As PLT-45, without the period.

## Permission Rules

As above.

## Database Impact

None expected.

## API Requirements

`GET /reports/{key}/preview` for the three keys; `POST /report-runs`.

## UI Requirements

- "As of {date and time}" stands where other reports have the period.

## Error Handling

As PLT-45.

## Notifications

As PLT-45.

## Audit Requirements

As PLT-45. A run that includes medical dates is marked in the audit entry.

## Acceptance Criteria

- The seven reports of Doc 09 §16 and the risk assessment report of Doc 30 can be read from these three.
- The expired count equals the "Needs attention" view for the same people and kinds of record.
- A project manager gets the status of their project's people, not of the company.

## Test Scenarios

- **Positive:** person on two projects; certificate renewed; expiring today; assessment with three revisions.
- **Negative:** without `workforce.personal.view`; draft revision above an approved one; archived person; assignment that ended yesterday.

## Future Improvements

Required certificates by position, with gaps; turnover of people; hazards most often assessed as High.
