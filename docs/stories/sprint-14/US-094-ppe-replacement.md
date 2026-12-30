# US-094 — PPE Replacement

| Field    | Value                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Epic     | Epic 11 — PPE Management (Doc 26 "PPE Replacement"; numbered per O-233)                                                              |
| Priority | Must                                                                                                                                 |
| Status   | Approved                                                                                                                             |
| Sources  | Product Book Doc 26 "Replacement History", "PPE Expiry", "Monitor Expiry → Replace if Required", rule 3; T-123 – T-125; O-256, O-258 |

## Business Goal

Expired, damaged or lost PPE is replaced in one step, the worker is never without it on record, and the history shows how often each worker's PPE is replaced — a sign of wear, misuse or the wrong product.

## User Story

As a **Supervisor**, I want to replace a worker's damaged helmet and see that it is already his third this year, so that he gets a new one now and I can look into why.

## Description

**Replace** (`projects.ppe.issue`) an **Issued** row:

- **Reason** (O-256): **Expired**, **Damaged**, **Lost**, **Worn out**, **Wrong size**, **Other** (text 5–200).
- **Old item**: status **Replaced**; for reusable items not lost, optional **"Return the old one to stock"** (movement `returned_to_stock`); otherwise disposed.
- **New issue**: same worker, item and size by default (size can change, e.g. "Wrong size"; item can change within the same category); quantity defaults to the old quantity; issue date today; expiry from the service life; optional receipt signature (T-119). Same rules as US-092: worker Active and assigned (`409 PPE_WORKER_NOT_ACTIVE`), stock available (`409 PPE_OUT_OF_STOCK`).
- Both changes happen in **one unit of work**; the new row has `replaces_id` = the old row.

**Replacement chain**: the worker page shows each current item with its chain ("Safety helmet — 3rd since 2026-03-02: Damaged 2026-08-14, Damaged 2026-12-30") and a **"Replaced 3 times in 12 months"** marker when an item was replaced three or more times in the last 12 months.

**Expiry** (T-125, O-258): the issue's expiry state is shown live — **In use**, **Expires in 5 days** (within notice days), **Expired** — on the worker page, the Issued register, the By worker view and My PPE. The daily `ppe.expiry` job sends `ppe.expiring` and `ppe.expired` digests once per issue and state. An **Expired, still in use** filter lists items to replace; **Replace** from it pre-selects the reason Expired.

## Actors

Issuers (`.issue`); the system (job); workers (My PPE).

## Preconditions

- The issue is Issued; for the new issue, stock and an active, assigned worker.

## User Flow

1. The digest "3 items expired today on RMX-02" arrives → Supervisor opens **Expired, still in use** → Ravi's safety helmet → **Replace** (reason Expired) → new helmet issued, old one Replaced.
2. A worker's helmet cracked → **Replace** → Damaged → the page shows "3rd since 2026-03-02" and the "Replaced 3 times in 12 months" marker.
3. Boots size 42 too small → **Replace** → Wrong size → size 43 → the old pair is disposed (boots are not reusable).

## Functional Requirements

The system shall:

1. Replace an Issued row with a reason, closing it as Replaced and creating the linked new issue in one unit of work.
2. Apply the US-092 rules to the new issue.
3. Optionally return a reusable old item to stock.
4. Show replacement chains and the frequent-replacement marker.
5. Show expiry state live and send expiry digests once per issue and state.

## Validation Rules

Reason required; Other text 5–200; new item in the same category; size per item; other fields as US-092.

## Permission Rules

`projects.ppe.issue`.

## Database Impact

`ppe_issue`: `replaces_id` on the new row, `replaced_reason`, `replaced_note`, `replaced_by`, `replaced_at` on the old row. Movements `issued` (new) and optionally `returned_to_stock` (old). Reminder keys per issue and expiry state (T-125).

## API Requirements

- `POST /api/v1/projects/{projectId}/ppe/issues/{id}/replace` `{ version, reason, note?, returnOldToStock?, new: { itemId?, size?, quantity?, expiresOn?, serial? }, receipt? }`.
- `GET …/ppe/workers/{memberId}` (chains and markers).

## UI Requirements

- Replace sheet: reason as chips; the new issue prefilled; stock on hand shown for the chosen size.
- Chain as a compact timeline under the current item; marker in words with an icon.
- Expiry states in words with an icon, never colour alone.

## Error Handling

| Case                             | Response                                                      |
| -------------------------------- | ------------------------------------------------------------- |
| Old row not Issued               | `409 PPE_ISSUE_CLOSED`                                        |
| Worker not Active / assigned     | `409 PPE_WORKER_NOT_ACTIVE` / `409 PPE_WORKER_NOT_ON_PROJECT` |
| Stock short                      | `409 PPE_OUT_OF_STOCK`                                        |
| Item in another category         | `422 VALIDATION_FAILED`                                       |
| Return to stock for non-reusable | `409 PPE_NOT_REUSABLE`                                        |

## Notifications

`ppe.expiring`, `ppe.expired` (daily digests), `ppe.low_stock` (PLT-38).

## Audit Requirements

`ppe.replaced` (reason, old and new ids, returned to stock yes/no), `ppe.issued` for the new row.

## Acceptance Criteria

- Doc 26 rule 3: expired PPE triggers a reminder, once per issue, on the day it expires (and once when it enters the notice window).
- A replacement either fully happens (old Replaced, new Issued, stock moved) or not at all.
- A replacement for a suspended worker is refused and the old row stays Issued.
- The replacement history is kept and shown as a chain.

## Test Scenarios

- **Positive:** replace for each reason; size change; reusable old item to stock; chain of three and the marker; expiry state per date; job digests once per state; Replace from Expired filter.
- **Negative:** replace a Returned row; suspended worker (old row unchanged); stock short (old row unchanged); item from another category; read-only company.

## Future Improvements

Automatic replacement requests from expiry; replacement cost reports; supplier quality reports from damage reasons (Doc 30).
