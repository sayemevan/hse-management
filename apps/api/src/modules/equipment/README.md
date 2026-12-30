# Equipment module (Sprint 15: PLT-40, US-095 – US-100)

One register of a company's machinery, tools and safety equipment: assigned to projects, inspected by
the inspection engine, with schedules, certificates, maintenance and holds. "Unsafe equipment should
never be used on site" (Doc 25).

| File                     | What it does                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `equipment.schema.ts`    | Categories, items, assignments, schedules, certificates, maintenance, holds, files.                                 |
| `equipment-access.ts`    | What the reader may do with an item, on a project or in the company register.                                       |
| `equipment-context.ts`   | Shared services of one request: loading, version guard, audit and timeline, files, who to notify.                   |
| `catalogue.service.ts`   | Categories with default schedules and required certificates, seeded on first use.                                   |
| `equipment.service.ts`   | Register, edit, assign, retire, lists, counts, the page, history, the offline pack.                                 |
| `records.service.ts`     | Schedules, certificates and maintenance.                                                                            |
| `hold.service.ts`        | Report unsafe, evidence, return to service, actions from a hold.                                                    |
| `equipment-subject.ts`   | What the inspection engine asks and tells this module (PLT-39).                                                     |
| `equipment-directory.ts` | What other modules may know: items of a project, availability, links.                                               |
| `due.job.ts`             | Daily `equipment.due`: inspections due and overdue, certificates expiring and expired.                              |
| `equipment.routes.ts`    | `/equipment-settings`, `/equipment` (company) and `/projects/{id}/equipment`; the item routes are the same on both. |

## Rules worth knowing

- **Availability isn't stored** (T-132): an item is Unavailable while it has an open hold, on every
  project. Overdue inspections and expired certificates warn and never block (O-275).
- **A hold opens in the inspection's own batch** when an inspection is submitted with the verdict
  `unsafe`. It ends as `corrected` when that same inspection is returned, corrected and approved as
  safe; otherwise only by a release.
- **Release needs evidence from someone else**: a later approved inspection that isn't unsafe (same
  template for a failed inspection), or, for a report, also a later maintenance record or "reported
  by mistake". A safe re-inspection never ends a hold by itself.
- **Schedules** move on when an inspection on their template is approved and isn't unsafe. An older
  inspection synced late never moves a date back.
- **Nothing is deleted**: triggers refuse deletes, changes to facts, and changes to closed holds.
  Certificates are renewed by a new row; certificates and maintenance are voided with a reason.
- **Offline**: only the inspection. The `project-equipment` pack lists the project's items; the server
  accepts work done while the item was on the project in the last 7 days.
