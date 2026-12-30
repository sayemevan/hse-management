# US-092 — PPE Assignment

| Field    | Value                                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 11 — PPE Management (Doc 26 "PPE Assignment"; numbered per O-233)                                                                |
| Priority | Must                                                                                                                                  |
| Status   | Approved                                                                                                                              |
| Sources  | Product Book Doc 26 "Issue PPE", "PPE Assignment History", rules 1 and 2; D-09; O-78; T-119, T-123, T-125, T-127; O-253, O-254, O-257 |

## Business Goal

Each worker leaves the store with the PPE their work needs, and the record shows exactly what they received, in which size, and when it must be replaced — and only people who are actually active on the project receive it.

## User Story

As a **Foreman**, I want to issue a helmet and safety boots to a new worker and have them sign for it, so that the worker is equipped and the issue is on record.

## Description

**Issue** (`projects.ppe.issue`; project accepts records):

- **Worker**: picker of workforce members assigned to the project today (search by name, employee ID, employer); shows status and warnings. Refused unless the member's status is **Active** and they are assigned to the project on the issue date (O-253, Doc 26 rule 1). Warning only: medical record expired.
- **Item** (active catalogue item), **size** (if sized; required), **quantity** (1–50).
- **Issue date** (today, or up to 30 days back), **expiry date** (default issue date + service life; editable, not before the issue date; or "No expiry").
- **Serial / batch number** (0–60), **note** (0–500).
- **Receipt** (optional): the worker draws a **signature** on the issuer's device (T-119, category `ppe_signature`) or the issuer ticks "Worker acknowledged verbally".
- Several items for one worker can be issued in one sheet (one issue row each, one unit of work, all-or-nothing).

The quantity is taken from the project store (movement `issued`, T-123); not enough stock → `409 PPE_OUT_OF_STOCK` with the on-hand count.

**Bulk issue** (O-254): one item and size to 1–50 workers (each quantity 1), e.g. hi-vis vests for a new crew; all-or-nothing — if any worker is not active or stock is short, nothing is issued and the response lists the refused workers and the shortfall. Receipts are not collected in bulk (individual signatures can be added afterwards from each issue, until it is closed).

The worker's **PPE page** and **My PPE** show the new items with their expiry state.

## Actors

Issuers (`.issue`): Foremen, Supervisors, Safety Officers, store keepers in those roles.

## Preconditions

- Stock received for the item and size (US-091).
- The worker is Active and assigned to the project.

## User Flow

1. Foreman → RMX-02 → PPE → **Issue** → worker "Ravi Kumar (EMP-2231)".
2. Adds Safety helmet (expiry 2029-12-30 by default), Safety boots size 42, Cotton gloves L × 2.
3. Ravi signs on the phone → **Issue** → three issues recorded; stock down.
4. Tries to issue boots to "Ali Hassan" → refused: "Status: Suspended — PPE can only be issued to active workers".
5. Bulk-issues hi-vis vests size L to three new workers.

## Functional Requirements

The system shall:

1. Issue PPE only to Active workforce members assigned to the project on the issue date.
2. Take the quantity from the project store in the same unit of work and refuse when stock is short.
3. Default the expiry date from the item's service life and allow it to be edited or removed.
4. Record an optional receipt signature or verbal acknowledgement.
5. Issue several items to one worker, or one item to many workers, all-or-nothing.
6. Record every issue with its movement and audit entry (Doc 26 rule 2).

## Validation Rules

Quantity 1–50; issue date today − 30 to today; expiry ≥ issue date; serial ≤ 60; note ≤ 500; size per item; up to 10 items per sheet; bulk 1–50 workers; signature per T-119.

## Permission Rules

`projects.ppe.issue`. Company-wide roles act in every project (O-45).

## Database Impact

`ppe_issue`: project_id, workforce_member_id, item_id, size, quantity, issued_on, expires_on, serial, note, status, receipt_method (`signed` / `verbal` / none), receipt_file_id, replaces_id, issued_by, created_at, version. `ppe_stock_movement` kind `issued` with `issue_id`. `ppe_file` for signatures.

## API Requirements

- `POST /api/v1/projects/{projectId}/ppe/issues` `{ workforceMemberId, items: [{ itemId, size?, quantity, issuedOn, expiresOn?, serial?, note? }], receipt? }` | `{ bulk: { itemId, size?, workforceMemberIds[], issuedOn, expiresOn? } }`.
- `POST …/ppe/issues/{id}/receipt` (signature PNG or `verbal`) for an Issued row without a receipt.
- `GET …/ppe/workers/{memberId}`.

## UI Requirements

- Issue sheet full-screen on a phone; worker picker shows status in words; refused workers greyed with the reason.
- Expiry default shown as "3 years (catalogue)"; the date in `<bdi dir="ltr">`.
- Signature pad (T-119) under "Received by Ravi Kumar".

## Error Handling

| Case                                  | Response                            |
| ------------------------------------- | ----------------------------------- |
| Worker not Active                     | `409 PPE_WORKER_NOT_ACTIVE`         |
| Worker not assigned on the issue date | `409 PPE_WORKER_NOT_ON_PROJECT`     |
| Not enough stock                      | `409 PPE_OUT_OF_STOCK` (on hand)    |
| Size missing                          | `422 PPE_SIZE_REQUIRED`             |
| Issue date out of range               | `422 PPE_DATE_OUT_OF_RANGE`         |
| Retired item                          | `409 PPE_ITEM_INACTIVE`             |
| Bad signature                         | `422 SIGNATURE_INVALID`             |
| Project On Hold / Closed              | `409 PROJECT_NOT_ACCEPTING_RECORDS` |

## Notifications

`ppe.low_stock` if the issue crosses the threshold (PLT-38).

## Audit Requirements

`ppe.issued` (item, size, quantity, worker, bulk yes/no), `ppe.receipt_recorded`.

## Acceptance Criteria

- Doc 26 rule 1: issuing to an On Leave, Suspended, Inactive or Terminated member is refused, and to an Active member not assigned on the date.
- Doc 26 rule 2: every issue has an `issued` movement and an audit entry.
- Bulk issue is all-or-nothing.
- The worker sees the issued items on My PPE.

## Test Scenarios

- **Positive:** issue three items with a signature; verbal receipt; bulk issue; default and edited expiry; no expiry; back-dated issue; receipt added later.
- **Negative:** each non-active status; not assigned; out of stock; bulk with one suspended worker (nothing issued); missing size; date 31 days back; retired item; On Hold project; Worker role issuing; read-only company.

## Future Improvements

Required PPE per job position with a "missing" checklist (O-261); issue from a mobile kiosk by badge scan; issue packs ("New starter kit").
