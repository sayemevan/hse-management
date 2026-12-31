# US-069 — Export PDF

| Field    | Value                                                                                                       |
| -------- | ----------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 10 — Reports & Dashboard (Doc 14)                                                                      |
| Priority | Must                                                                                                        |
| Status   | Approved                                                                                                    |
| Sources  | Doc 30; Master Rules "Reports"; D-22; Q-33; T-166, T-167, T-169, T-170; O-330, O-340 – O-343, O-347 – O-349 |

## Business Goal

A report leaves the platform ready to send, in the company's name, with no formatting work.

## User Story

As a **Project Manager**, I want a PDF in my language with our logo, so that I can send it to the client as it is.

## Description

Every report page and the three record pages (inspection, permit, safety event) have a **PDF** button.

1. The person sees the preview and presses **PDF**.
2. The button shows "Preparing…". The person may stay or leave.
3. **Download** appears; the file is also in **My reports**.

The layout is in PLT-45. File name: `RMX-02 Safety events 2026-02.pdf`; for several projects the company name replaces the code; for a record `RMX-02-INS-0044.pdf`. In Arabic the title is Arabic, with the Latin code first.

A report with no records is still made: it says "No records match these filters", which can itself be the answer.

## Actors

As the report.

## Preconditions

- The spike of PLT-45 passed, or the PO chose the fallback.

## User Flow

As above.

## Functional Requirements

The system shall:

1. Print the same numbers and rows as the preview built from the same data (T-166). If data changed in between, the PDF holds the newer numbers and its own time.
2. Print every filter in words, so that a printed page explains itself.
3. Embed both fonts, so that it looks the same on every device.
4. Set the PDF's title and language.
5. Reduce photos to at most 1,200 px on the long side.
6. Never send the file by email or publish a link to it.

## Validation Rules

At most 1,000 table rows (O-340), counted over all tables of the report.

## Permission Rules

As PLT-45.

## Database Impact

As PLT-45.

## API Requirements

`POST /report-runs` with `{ reportKey, format: "pdf", filters | recordId }` → `202` with the run.

## UI Requirements

- The button names the limit when it is exceeded: "1,840 rows. A PDF holds up to 1,000. Narrow the filters or use Excel."
- Works at 375 px; on a phone the file opens in the device's viewer.
- Progress is announced to screen readers.

## Error Handling

| Case                  | Shown                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------- |
| PDF service down      | Run `failed` after two more tries: "The PDF couldn't be made. Try again later or use Excel." |
| Logo can't be read    | The company name in its place                                                                |
| A photo can't be read | "Photo not available" in its place                                                           |

## Notifications

As PLT-45.

## Audit Requirements

As PLT-45.

## Acceptance Criteria

- The same report in Arabic and English holds the same numbers.
- An Arabic PDF is read and approved by a person who reads Arabic.
- Company Branding, Consistent Report Layout and Filters (Master Rules) hold for every PDF.

## Test Scenarios

- **Positive:** no logo; long project names; mixed Arabic and English in one cell; 1,000 rows; no rows.
- **Negative:** 1,001 rows; HTML in a comment; an address of an outside image in a text; a renderer that never answers.

## Future Improvements

Signatures on the last page; PDF/A for archives; a cover page.
