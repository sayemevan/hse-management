# US-070 — Export Excel, also from the Main Lists

| Field    | Value                                                                                                 |
| -------- | ----------------------------------------------------------------------------------------------------- |
| Epic     | Epic 10 — Reports & Dashboard (Doc 14)                                                                |
| Priority | Must                                                                                                  |
| Status   | Approved                                                                                              |
| Sources  | Doc 30; Master Rules "Reports"; Doc 27, 28 reports; US-080 "Future"; D-22; T-166, T-168; O-340, O-346 |

## Business Goal

People can work further with their own data, and a company can always take it along (D-18).

## User Story

As a **Consultant**, I want the filtered list as an Excel file, so that I can sort and compare it with my own.

## Description

### Reports

Each report has an **Excel** button beside PDF. The file has a sheet **About** (title, company, projects, period, filters, made by, made on) and one sheet per table. Charts aren't exported; their numbers are.

### Lists

An **Export** button on these lists gives the rows that match the current filters, not just those loaded on the screen:

| List                                                           | Permission beside the list's own          |
| -------------------------------------------------------------- | ----------------------------------------- |
| Actions, inspections, permits, safety events, risk assessments | `projects.reports.create`                 |
| Toolbox talks (topic, date, conductor, number of attendees)    | `projects.reports.create`                 |
| Waste records, emergency drills                                | `projects.reports.create`                 |
| Equipment of a project                                         | `projects.reports.create`                 |
| Workforce directory, company equipment                         | `reports.workforce.create`                |
| Projects                                                       | `projects.reports.create` in each project |

The lists that have a register report use it; the others get one definition each. **Not exported**: documents, users, PPE issues, emergency responses, search results.

The workforce export holds name, employee ID, employer, position, category, status and projects. Phone numbers, contacts, identity numbers, nationality and medical data are never exported.

### Cells

Dates are real dates, numbers are numbers, so sorting and sums work. References and names are text. The header row is fixed and has filters. An Arabic file runs right to left.

## Actors

As the report or list.

## Preconditions

- PLT-45.

## User Flow

1. Actions, filter Overdue and High → **Export** → "38 rows" → Download → the same 38 in Excel.

## Functional Requirements

The system shall:

1. Export the rows the list shows this person with these filters, in the same order.
2. Write every text as text. A title starting with `=`, `+`, `-` or `@` appears as typed and is never calculated.
3. Use the list's status and type names in the person's language.
4. Remove characters that Excel files don't allow, and cut a text at Excel's limit of 32,767 characters with "…".
5. Keep memory use level: rows are read and written in parts.

## Validation Rules

At most 20,000 rows (O-340). Sheet names up to 31 characters.

## Permission Rules

As the table above, read again when the file is built.

## Database Impact

As PLT-45.

## API Requirements

`POST /report-runs` with `{ reportKey, format: "xlsx", filters }`. Lists without a report use keys such as `waste.register`; they appear on their list, not on the Reports page.

## UI Requirements

- The button is hidden without permission and disabled, with the reason, above the limit.
- On a phone it is in the list's menu, not beside the main button.

## Error Handling

As PLT-45. With no rows, the button is disabled: "Nothing to export".

## Notifications

As PLT-45.

## Audit Requirements

As PLT-45: taking data out of the platform is recorded, with filters and number of rows.

## Acceptance Criteria

- The file opens in Excel without a repair message, in both languages.
- The row count equals the list's total.
- An export without filters by a read-only company works.

## Test Scenarios

- **Positive:** each list; 20,000 rows; Arabic; empty cells; dates at midnight in the company time zone.
- **Negative:** formula texts; control characters; 20,001 rows; permission removed while waiting.

## Future Improvements

Choosing columns; one file with everything a company has, for leaving the platform.
