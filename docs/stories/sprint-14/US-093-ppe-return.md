# US-093 — PPE Return

| Field    | Value                                                                                       |
| -------- | ------------------------------------------------------------------------------------------- |
| Epic     | Epic 11 — PPE Management (Doc 26 "PPE Return"; numbered per O-233)                          |
| Priority | Must                                                                                        |
| Status   | Approved                                                                                    |
| Sources  | Product Book Doc 26 "Return PPE", "Stock Status", rule 4; T-123, T-124; O-253, O-255, O-257 |

## Business Goal

When a worker hands PPE back — leaving the project, finishing a task, or because it is damaged — the record closes the issue, reusable items go back on the shelf, and lost items are explained.

## User Story

As a **Safety Officer**, I want to record a worker returning a harness at the end of a task, so that it goes back into stock and the worker's record is up to date.

## Description

**Return** (`projects.ppe.issue`) an **Issued** row:

- **Condition** (O-255):
  - **Reusable** — only for items marked reusable (`409 PPE_NOT_REUSABLE` otherwise) → back to stock, movement `returned_to_stock` (+quantity);
  - **Damaged** or **Expired** — disposed, no stock change;
  - **Lost** — status **Lost**, reason required (5–500), no stock change.
- **Return date**: today or up to 30 days back, not before the issue date.
- **Quantity**: the whole issue by default; a **partial** return (e.g. 1 of 2 pairs of gloves) splits the row: the returned part becomes a new row with status Returned (linked to the original by `split_from_id`), the original keeps the remaining quantity and stays Issued. Identity columns of the original are unchanged except `quantity`, which may only decrease through a split (checked in the trigger).
- **Note** (0–500) and up to 3 **photos** (e.g. of the damage) in `ppe_file`.

Returns are allowed for workers who are no longer Active or assigned (a leaving worker hands PPE back, O-253) and on **On Hold** projects. Returned and Lost rows are final.

The worker page shows "Returned 2026-12-30 · reusable, back to stock" or "Lost — reason". The return is part of the worker's permanent history (Doc 26 rule 4).

**Leaving workers**: when a workforce member is set Inactive or Terminated (O-78), the worker's PPE page and the **By worker** view show "Leaving — 4 items not returned" for `.issue` holders; no automatic return.

## Actors

Issuers (`.issue`).

## Preconditions

- The issue is Issued.

## User Flow

1. A worker finishes the façade task → Safety Officer opens his PPE page → Full-body harness → **Return** → Reusable → harness back in stock (+1).
2. Another worker reports losing ear muffs → **Return** → Lost "Left on the bus, not found" → status Lost.
3. A worker returns 1 of 2 pairs of cut-resistant gloves → Damaged, photo → split; 1 pair still Issued.

## Functional Requirements

The system shall:

1. Close an Issued row as Returned or Lost with a condition, date and optional note and photos.
2. Return reusable items to stock with a ledger movement; never return non-reusable items to stock.
3. Split partial returns without changing the original's identity.
4. Allow returns for non-active workers and on On Hold projects.
5. Show unreturned items of leaving workers.

## Validation Rules

Return date: issue date ≤ date ≤ today, not more than 30 days back; partial quantity 1 to quantity − 1; reason for Lost 5–500; note ≤ 500; ≤ 3 photos (10 MB, JPEG / PNG / WebP / PDF).

## Permission Rules

`projects.ppe.issue`.

## Database Impact

`ppe_issue`: `returned_on`, `return_condition` (`reusable` / `damaged` / `expired` / `lost`), `return_note`, `returned_by`, `split_from_id`. Movement `returned_to_stock`. `ppe_file` owner kind `return`.

## API Requirements

- `POST /api/v1/projects/{projectId}/ppe/issues/{id}/return` `{ version, condition, returnedOn, quantity?, reason?, note? }`.
- `POST …/ppe/issues/{id}/files` (owner kind `return`).

## UI Requirements

- Return sheet: condition as four large choices with words and icons; "Reusable" disabled with "This item can't be returned to stock" for non-reusable items.
- Partial quantity stepper only when quantity > 1.

## Error Handling

| Case                             | Response                    |
| -------------------------------- | --------------------------- |
| Reusable for a non-reusable item | `409 PPE_NOT_REUSABLE`      |
| Issue not Issued                 | `409 PPE_ISSUE_CLOSED`      |
| Date out of range                | `422 PPE_DATE_OUT_OF_RANGE` |
| Partial quantity invalid         | `422 VALIDATION_FAILED`     |
| Stale version                    | `409 CONFLICT`              |

## Notifications

None (low-stock re-arms when a reusable return lifts on hand above the threshold).

## Audit Requirements

`ppe.returned` (condition, quantity, split yes/no), `ppe.lost`.

## Acceptance Criteria

- A reusable return adds exactly the returned quantity back to stock with a movement.
- A non-reusable item can't be returned to stock.
- A partial return keeps the original row's identity and history.
- Returned and Lost rows can't change again.

## Test Scenarios

- **Positive:** reusable return; damaged; expired; lost with reason; partial return; return by a terminated worker; return on an On Hold project.
- **Negative:** reusable on gloves; return twice; date before issue; partial quantity equal to the whole; delete a returned row in SQL; read-only company.

## Future Improvements

Inspection of returned reusable items before restocking; return reminders when a worker's assignment ends; deductions for lost PPE (out of scope: payroll).
