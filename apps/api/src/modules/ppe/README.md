# PPE module (Sprint 14: PLT-38, US-091 – US-094)

Personal protective equipment: a company catalogue, one store per project whose stock is a
ledger, issues to workers with a history nobody can delete, returns, replacements, voids, expiry
reminders and My PPE.

| File                   | What it does                                                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ppe.schema.ts`        | Categories, items, stock, stock movements, issues, files.                                                                                                                                                                |
| `catalogue.service.ts` | Seeds (eight categories and twenty-one items on first use), categories and items with retire and reactivate; a size already stocked or issued can't be removed (`409 PPE_IN_USE`).                                       |
| `ppe.service.ts`       | Access, stock, movements, receive, adjust, write off, threshold, delivery-note files; issues (single or bulk, all or nothing), receipt signatures, return (partial splits), replace, void; workers, worker page, My PPE. |
| `expiry.job.ts`        | `ppe.expiry` on the daily runner: one reminder key per issue, state and expiry date; a digest to the project's issuers and one notice to the worker's linked user.                                                       |
| `ppe.routes.ts`        | `/ppe-settings/categories`, `/ppe-settings/items`, the project routes under `/projects/{id}/ppe` and `/me/ppe`.                                                                                                          |

## Rules worth knowing

- **Stock is a ledger** (T-123): every change writes a `ppe_stock_movement` row and updates
  `ppe_stock.on_hand` in the same batch. A CHECK constraint keeps on-hand at zero or more; its
  failure becomes `409 PPE_OUT_OF_STOCK`, so two people issuing the last unit can't both
  succeed. Movements can't be updated or deleted (triggers).
- **Issues are history** (T-124): `ppe_issue` rows are never deleted. The `ppe_issue_identity`
  trigger refuses changes to the worker, project, item, size and issue date, and lets the
  quantity only go down while the issue is still issued (a partial return splits off a new row
  with `split_from_id`). `ppe_issue_closed_read_only` refuses every update once an issue is
  returned, lost, replaced or voided.
- **Who can receive an issue** (O-253): an Active workforce member assigned to the project on the
  issue date. Issues are made on Mobilization and Active projects; returns, voids and receipts
  also on On Hold projects.
- **Expiry** (T-125) is worked out on every read from `expires_on` and today in the project time
  zone (`ppeIssueState`); the job only reminds. Low stock is notified once per crossing of the
  threshold (`low_notified`), and re-armed when stock rises above it.
- **Void** puts the quantity back with a `void_reversal` movement and needs `.stock`.
