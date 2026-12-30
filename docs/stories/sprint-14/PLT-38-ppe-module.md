# PLT-38 — PPE Module: Model, Stock Ledger, Issue Register, Worker View, Expiry Job, History Protection

| Field    | Value                                                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 26 — Epic 11: PPE Management; numbered per O-233)                                                                                                   |
| Priority | Must                                                                                                                                                                      |
| Status   | Approved                                                                                                                                                                  |
| Sources  | Product Book Doc 26 (all); Doc 09 (workforce); Master Rules "Module Independence", "Master Data" ("PPE Categories"); D-09; O-78; T-35, T-60; T-122 – T-127; O-249 – O-262 |

## Business Goal

Every item of PPE given to a worker is on record — what, which size, when, by whom, until when — and the store's stock always matches what came in and went out, so that the site can prove each worker was equipped and replace PPE before it expires.

## User Story

As an **HSE Manager**, I want one register of PPE stock and issues per project, with a full history per worker that nobody can delete, so that I can show an auditor what each worker received and see what is expiring.

## Description

### Records

- **Catalogue** (company): categories and items (US-091).
- **Stock** (per project store, T-122, O-251): `ppe_stock` per (project, item, size) with on hand and an optional low-stock threshold.
- **Stock ledger** (T-123): every change is a `ppe_stock_movement` — `received`, `issued`, `returned_to_stock`, `written_off`, `adjusted`, plus `void_reversal`. On hand is changed in the same `UnitOfWork` by a conditional update that never goes below zero.
- **Issues** (US-092 – US-094): one row per issue to one worker; statuses **Issued**, **Returned**, **Lost**, **Replaced**, **Voided**. Expiry state (`in_use`, `expiring`, `expired`) is derived from `expires_on` and today (T-125), never stored.

### Issue statuses

| Transition | From   | To       | Actor    | Guards / effect                                                                                           |
| ---------- | ------ | -------- | -------- | --------------------------------------------------------------------------------------------------------- |
| `issue`    | —      | Issued   | `.issue` | Active worker assigned on the date (O-253); stock available; movement `issued` (−q)                       |
| `return`   | Issued | Returned | `.issue` | Condition Reusable → movement `returned_to_stock` (+q), only for reusable items; Damaged / Expired → none |
| `lose`     | Issued | Lost     | `.issue` | Reason required; no movement                                                                              |
| `replace`  | Issued | Replaced | `.issue` | Creates the new Issued row (`replaces_id`) in the same unit of work (US-094)                              |
| `void`     | Issued | Voided   | `.stock` | Reason 5–500; movement `void_reversal` (+q) — a mistaken entry; stays in history                          |

Returned, Lost, Replaced and Voided are final. Every change is a conditional update on (`status`, `version`).

### History protection (T-124)

Triggers refuse `DELETE` on `ppe_issue` and `ppe_stock_movement`, and updates of `ppe_issue.workforce_member_id`, `project_id`, `item_id`, `size`, `quantity`, `issued_on`, `issued_by`. Corrections are voids. Categories and items in use are retired, never deleted (`409 PPE_IN_USE`).

### Register views (O-260)

Project tab **PPE**:

- **Stock**: item, category, size, on hand, threshold, "Low stock" in words and icon; Receive / Adjust / Write off (US-091); movements per row.
- **Issued**: worker, item, size, quantity, issue date, expiry date and state, status; filters worker, item, category, state (In use, Expiring within 30 days, Expired), status; search by worker name or employee ID; counts **In use**, **Expiring soon**, **Expired, still in use**, **Low-stock items**.
- **By worker**: every worker assigned to the project today, with their current items count and an "expired items" count; opens the **worker PPE page** (current items, then full history with replacement chains).

**My PPE** (`/me/ppe`, T-126): the signed-in user's linked workforce profile (D-09) — current items with expiry state, across all projects, and history. No project permission needed; nothing about other workers.

**Workforce profile** (web composition, O-240 pattern): a read-only "PPE issued" section that calls the PPE route `GET /projects/{id}/ppe/workers/{memberId}` for each project the viewer holds `projects.ppe.view` on.

### Expiry job (T-125, O-258)

`ppe.expiry` runs on the daily cron after `workforce.expiry`, per company in its time zone: finds Issued rows whose `expires_on` is within the item's notice days or reached today; sends **one digest per recipient per project** (`ppe.expiring`, `ppe.expired`) listing the new items, through the reminders service with keys per issue and date so each issue is reminded once per state. Recipients: `projects.ppe.issue` holders on the project and the worker's linked user.

### Low stock (O-258)

When an issue or write-off takes on hand to or below the threshold, `ppe.low_stock` goes to `projects.ppe.stock` holders once; receiving stock above the threshold re-arms it.

## Actors

Store keepers and safety staff (`.issue`, `.stock`), managers and auditors (`.view`), workers (My PPE), the system (job).

## Preconditions

- Workforce members and project assignments exist (Sprint 7).
- Catalogue seeded or created (US-091).

## User Flow

1. The Safety Officer opens RMX-02 → **PPE** → Stock → receives helmets and boots (US-091).
2. Issues to workers (US-092); returns and replaces (US-093, US-094).
3. Each morning the job sends "3 items expiring this week on RMX-02" to the store keepers.
4. A worker opens **My PPE** and sees their helmet expires on 2027-03-01.

## Functional Requirements

The system shall:

1. Keep stock per project, item and size, changed only through ledger movements in the same unit of work.
2. Refuse any change that takes on hand below zero.
3. Enforce the issue statuses and their effects.
4. Refuse deletes and identity changes of issues and movements in SQL.
5. Derive expiry state from the date in the company time zone.
6. Send expiring and expired digests once per issue and state; low-stock once per crossing.
7. Show a worker their own PPE without any project permission.

## Validation Rules

Quantities whole numbers (T-127); reasons 5–500; dates in the company time zone.

## Permission Rules

`projects.ppe.view`, `.issue`, `.stock`; `ppe.settings.manage` (O-259). Company-wide roles act in every project (O-45). Closed and Archived projects read-only (O-53); On Hold projects allow returns, write-offs and viewing, but not receipts or issues (`409 PROJECT_NOT_ACCEPTING_RECORDS`).

## Database Impact

Tables `ppe_category`, `ppe_item`, `ppe_stock`, `ppe_stock_movement`, `ppe_issue`, `ppe_file` (T-122). Unique (`project_id`, `item_id`, `size`) on `ppe_stock`. Indexes: `ppe_issue` (`project_id`, `status`, `expires_on`), (`workforce_member_id`, `status`). `CHECK (on_hand >= 0)`. Triggers per T-124.

## API Requirements

- `GET /api/v1/projects/{projectId}/ppe/stock`, `GET …/ppe/stock/{stockId}/movements`.
- `GET /api/v1/projects/{projectId}/ppe/issues?worker=&item=&category=&state=&status=&search=&offset=&limit=`.
- `GET …/ppe/workers`, `GET …/ppe/workers/{memberId}`.
- `POST …/ppe/issues/{id}/void` `{ version, reason }`.
- `GET /api/v1/me/ppe`.

## UI Requirements

- PPE tab with Stock, Issued and By worker as tabs; counts as chips.
- Expiry state in words with an icon ("Expires in 5 days", "Expired 2 days ago"); dates in `<bdi dir="ltr">`.
- Cards on phones; tables from 1,024 px.

## Error Handling

| Case                                | Response                            |
| ----------------------------------- | ----------------------------------- |
| On hand would go below zero         | `409 PPE_OUT_OF_STOCK` (on hand)    |
| Change on a final issue             | `409 PPE_ISSUE_CLOSED`              |
| Stale version                       | `409 CONFLICT`                      |
| Delete or retire-in-use mistakes    | `409 PPE_IN_USE`                    |
| Receipt or issue on On Hold project | `409 PROJECT_NOT_ACCEPTING_RECORDS` |

## Notifications

`ppe.expiring`, `ppe.expired` (digests), `ppe.low_stock`. Recipients must be able to view (T-41), except the worker's own My PPE notice.

## Audit Requirements

`ppe.stock_received`, `.stock_adjusted`, `.stock_written_off`, `.threshold_changed`, `ppe.issued`, `.returned`, `.lost`, `.replaced`, `.voided`.

## Acceptance Criteria

- Doc 26 rule 2: every issue has a matching `issued` movement; on hand equals the sum of the ledger.
- Doc 26 rule 3: an item past its expiry date is shown Expired at once and reminded by the next daily run, once.
- Doc 26 rule 4: deleting an issue or movement fails in SQL; a void keeps the row and reverses stock with a new movement.
- Two issues racing for the last unit: one succeeds, one gets `PPE_OUT_OF_STOCK`.
- `/me/ppe` returns only the caller's own items.

## Test Scenarios

- **Positive:** ledger sums; void; digests once per state; low-stock once and re-armed; My PPE across projects; By worker counts.
- **Negative:** racing issues; delete in SQL; identity update in SQL; void without `.stock`; change after Returned; My PPE for a user without a profile (empty list); read-only company.

## Future Improvements

Central store and transfers (O-252); PPE requirements per job position (O-261); purchasing; barcode scanning; PPE inspection results linked to issued items.
