# US-066 — Inspection Reports

| Field    | Value                                                          |
| -------- | -------------------------------------------------------------- |
| Epic     | Epic 10 — Reports & Dashboard (Doc 14)                         |
| Priority | Must                                                           |
| Status   | Approved                                                       |
| Sources  | Doc 10 §17; Doc 30; T-164 – T-166, T-174; O-335 – O-337, O-349 |

## Business Goal

Management sees whether planned inspections are done and what they find.

## User Story

As an **HSE Manager**, I want a monthly inspection report, so that I can show what was checked, what failed and what is still open.

## Description

### Inspection summary (`inspections.summary`)

Covers inspections **planned** for a day in the period, or without a plan **inspected** in it. Cancelled ones are counted once, on their own line, and left out of everything else.

| Block               | Content                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| Figures             | Total, submitted, approved or closed, overdue, cancelled, **completion rate**, **on time**, average score |
| Chart               | Planned and submitted per month                                                                           |
| Table: by template  | Total, submitted, average score, passed, failed, findings                                                 |
| Table: by project   | The same, when the report covers several projects                                                         |
| Table: by inspector | Assigned, submitted, on time, sent back. Only with `projects.inspections.manage` (O-337)                  |

**Definitions**, printed under the figures:

- **Completion rate** = planned inspections submitted at least once ÷ planned inspections whose day has come.
- **On time** = planned inspections inspected on or before the planned day ÷ planned inspections submitted.
- **Average score** = mean of the inspections with a percentage score. "—" when there are none.

### Findings (`inspections.findings`)

Findings of approved and closed inspections whose **inspection day** is in the period.

| Block    | Content                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------- |
| Figures  | Total, open, resolved, no action needed, overdue                                                |
| Charts   | By severity; by category (10 highest)                                                           |
| Tables   | By project; **items that failed most often** (20: template, item, times checked, times failed)  |
| Register | Reference, description, severity, category, place, responsible, due date, status, action number |

### One inspection (`inspections.record`, PDF)

From a **submitted, approved or closed** inspection's page: header data, place, inspector, weather, score, every section with item, result and comment, photos (up to 4 per item, reduced), findings with their actions, approval. The status is printed; a cancelled inspection carries "Cancelled" on every page.

### Filters

Projects, period, template, category, inspector, place (with one project), status.

## Actors

Holders of `projects.reports.create` with `projects.inspections.view`.

## Preconditions

- PLT-45.

## User Flow

1. Reports → Inspection summary → Last month → all projects → the preview.
2. Tap "Failed 6" in the template table → the inspection list with that template and period.
3. **PDF**.

## Functional Requirements

The system shall:

1. Use the visibility rule of the inspection list.
2. Print the definitions of the rates with the numbers they come from ("41 of 48").
3. Use each inspection's own template version for item names.
4. Show "—" instead of a rate when there is nothing to divide by.

## Validation Rules

As PLT-45.

## Permission Rules

As PLT-45; the inspector table as O-337, per project: inspectors of projects without `.manage` are left out, and the table says so.

## Database Impact

None expected; an index on the inspection day if the speed test needs it.

## API Requirements

`GET /reports/inspections.summary/preview`, `…/inspections.findings/preview`; `POST /report-runs`.

## UI Requirements

- Filters use the panel of US-080. The address keeps them.
- Wide tables scroll inside themselves on a phone.

## Error Handling

As PLT-45. PDF of a draft or running inspection: `409 REPORT_RECORD_DRAFT`; the button isn't shown.

## Notifications

As PLT-45.

## Audit Requirements

As PLT-45. The PDF of one inspection is also in its history.

## Acceptance Criteria

- The seven reports of Doc 10 §17 can be read from these two.
- The totals equal the inspection list with the same filters.
- A supervisor's own draft doesn't appear in a colleague's report.

## Test Scenarios

- **Positive:** planned and unplanned; submitted late; sent back twice; two template versions; no scores at all.
- **Negative:** without `.manage`, no names; cancelled; planned for tomorrow (not counted as missed); photo that can't be read (a note in its place).

## Future Improvements

Scheduled delivery (Q-34); comparison with the previous period; inspection coverage by area.
