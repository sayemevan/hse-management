# US-091 — PPE Registration

| Field    | Value                                                                                                                                                |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 11 — PPE Management (Doc 26 "PPE Registration"; numbered per O-233)                                                                             |
| Priority | Must                                                                                                                                                 |
| Status   | Approved                                                                                                                                             |
| Sources  | Product Book Doc 26 "PPE Register", "PPE Categories", "Stock Status", "Register PPE"; Master Rules "Master Data"; T-122, T-123, T-127; O-249 – O-252 |

## Business Goal

The company describes its PPE once — what items it uses, in which sizes, how long they last — and each project's store knows how many of each it holds.

## User Story

As a **Safety Officer**, I want to register the PPE types we use and receive deliveries into the project store, so that I know what is in stock before issuing to workers.

## Description

### Categories (O-249)

`ppe.settings.manage` holders manage categories (name in English and Arabic, 2–80; active / retired; up to 50). Seeded on first use: Head protection, Eye and face protection, Hearing protection, Respiratory protection, Hand protection, Foot protection, Body protection and high-visibility, Fall protection, Other.

### Catalogue items (O-250)

Name (English and Arabic, 2–120), category, standard / specification (0–120), **sizes** (none = one size, or 1–20 labels of 1–10 characters, ordered), **service life** in days (optional, 1–3,650), **expiry notice** days (1–90, default 14), **reusable** (default no), active / retired. Up to 300 items. Sizes can be **added** while in use; a size in use can't be removed (`409 PPE_IN_USE`). Seeded on first use:

| Item                         | Category        | Sizes            | Service life | Reusable |
| ---------------------------- | --------------- | ---------------- | ------------ | -------- |
| Safety helmet                | Head            | one size         | 1,095 days   | no       |
| Bump cap                     | Head            | one size         | 730          | no       |
| Safety glasses               | Eye and face    | one size         | —            | no       |
| Goggles                      | Eye and face    | one size         | —            | no       |
| Face shield                  | Eye and face    | one size         | —            | yes      |
| Welding helmet               | Eye and face    | one size         | —            | yes      |
| Ear plugs (pair)             | Hearing         | one size         | —            | no       |
| Ear muffs                    | Hearing         | one size         | —            | yes      |
| FFP2 disposable mask         | Respiratory     | one size         | —            | no       |
| Half-face respirator         | Respiratory     | S, M, L          | 1,825        | yes      |
| Cotton gloves (pair)         | Hand            | S, M, L, XL      | —            | no       |
| Cut-resistant gloves (pair)  | Hand            | 7, 8, 9, 10, 11  | —            | no       |
| Welding gloves (pair)        | Hand            | one size         | —            | no       |
| Safety boots (pair)          | Foot            | 38 – 47          | 365          | no       |
| Rubber boots (pair)          | Foot            | 38 – 47          | —            | no       |
| Coverall                     | Body / hi-vis   | S, M, L, XL, XXL | 365          | no       |
| Hi-vis vest                  | Body / hi-vis   | M, L, XL, XXL    | 365          | no       |
| Full-body harness            | Fall protection | M/L, XL          | 1,825        | yes      |
| Double lanyard with absorber | Fall protection | one size         | 1,825        | yes      |
| Cooling towel                | Other           | one size         | —            | no       |

Arabic names are supplied in the seed for PO review.

### Project store (O-251, T-123)

On the project **PPE › Stock** tab, `projects.ppe.stock` holders:

- **Receive**: item, size (if sized), quantity (1–10,000), date (today or up to 30 days back), reference (0–120, e.g. "DN-55821"), note (0–500), up to 5 files (delivery note) → movement `received`; creates the `ppe_stock` row on first receipt.
- **Adjust**: +/- quantity with a reason (5–500) → movement `adjusted`; never below zero.
- **Write off**: quantity with a reason (Damaged in store, Expired in store, Transferred out, Other + text) → movement `written_off`.
- **Threshold**: low-stock threshold 0–10,000 (0 = none).

Every holder of `.view` sees stock and movements.

## Actors

Catalogue managers (`ppe.settings.manage`), store keepers (`projects.ppe.stock`), readers (`.view`).

## Preconditions

- For receipts: the project accepts records (not On Hold, O-224 pattern).

## User Flow

1. The HSE Manager reviews the seeded catalogue, adds "Cooling vest" (Other, S–XL, reusable).
2. The Safety Officer → RMX-02 → PPE → Stock → **Receive** → Safety helmet × 20, reference DN-55821; Safety boots size 42 × 10.
3. Sets the helmet threshold to 5.
4. Counts 19 helmets on the shelf → **Adjust** −1 "Count correction 2026-12-30".

## Functional Requirements

The system shall:

1. Manage categories and items in both languages within the limits; seed them once per company.
2. Retire categories and items instead of deleting them once used.
3. Record receipts, adjustments and write-offs as ledger movements with on-hand updated atomically.
4. Keep stock per project, item and size.
5. Show stock with low-stock state and movement history.

## Validation Rules

See the limits above; size required for sized items (`422 PPE_SIZE_REQUIRED`) and must be one of the item's sizes; retired items can't be received (`409 PPE_ITEM_INACTIVE`).

## Permission Rules

Catalogue: `ppe.settings.manage`. Stock writes: `projects.ppe.stock`. Reading: `projects.ppe.view`. Active catalogue items are readable by everyone with `.view` on any project.

## Database Impact

`ppe_category` (name_en, name_ar, status, seed_key, position); `ppe_item` (category_id, name_en, name_ar, standard, sizes JSON, service_life_days, notice_days, reusable, status, seed_key); `ppe_stock` (project_id, item_id, size, on_hand, threshold, low_notified); `ppe_stock_movement` (stock_id, kind, quantity, reason, reference, occurred_on, issue_id, by, at); `ppe_file` (owner kind `receipt` for delivery notes).

## API Requirements

- `GET`, `POST /api/v1/ppe-settings/categories`, `PATCH …/{id}`, `POST …/{id}/retire`, `…/reactivate`.
- `GET`, `POST /api/v1/ppe-settings/items`, `PATCH …/{id}`, `POST …/{id}/retire`, `…/reactivate`.
- `GET /api/v1/projects/{projectId}/ppe/catalogue`.
- `GET …/ppe/stock`; `POST …/ppe/stock/receipts`, `…/adjustments`, `…/write-offs`; `PATCH …/ppe/stock/{stockId}` `{ threshold }`; `GET …/ppe/stock/{stockId}/movements`.

## UI Requirements

- Settings › PPE: categories and items lists with search and status filter; item editor with a size list editor (add, reorder) and English / Arabic fields.
- Stock rows: item and size, on hand in large digits, "Low stock" in words with an icon.
- Receive sheet: item picker grouped by category, size chips, numeric keypad for quantity; full-screen on a phone.

## Error Handling

| Case                              | Response                                          |
| --------------------------------- | ------------------------------------------------- |
| Size missing / not in the item    | `422 PPE_SIZE_REQUIRED` / `422 VALIDATION_FAILED` |
| Retired item                      | `409 PPE_ITEM_INACTIVE`                           |
| Adjust or write off below zero    | `409 PPE_OUT_OF_STOCK`                            |
| 51st category / 301st item        | `409 PPE_LIMIT`                                   |
| Removing a size in use / deleting | `409 PPE_IN_USE`                                  |
| Receipt on an On Hold project     | `409 PROJECT_NOT_ACCEPTING_RECORDS`               |

## Notifications

`ppe.low_stock` (PLT-38) after write-offs and adjustments.

## Audit Requirements

`ppe_category.created`, `.updated`, `.retired`; `ppe_item.created`, `.updated`, `.retired`; `ppe.stock_received`, `.stock_adjusted`, `.stock_written_off`, `.threshold_changed`.

## Acceptance Criteria

- PPE categories are company-configurable master data in both languages (Master Rules).
- On hand always equals the sum of the item's movements.
- Stock can't go below zero by any route.

## Test Scenarios

- **Positive:** seeds once; item with sizes; add a size in use; receive, adjust, write off; threshold; movements list.
- **Negative:** missing size; wrong size; retired item; adjust below zero; remove a size in use; 301st item; Supervisor receiving (no `.stock`); On Hold receipt; read-only company.

## Future Improvements

Central store and transfers (O-252); supplier and cost per receipt; barcode labels; expiry dates of stock batches.
