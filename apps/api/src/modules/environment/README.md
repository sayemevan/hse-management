# Environment module (Sprint 16: PLT-41, US-103, US-105)

Waste types, waste records and the overview of the Environment tab. The rest of environmental
management lives where it already was: observations and spills are safety events (T-140),
environmental inspections are inspections, and their actions carry the topic `environment` (T-143).

| File                     | What it does                                                                              |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `environment.schema.ts`  | Waste types, records and files.                                                           |
| `environment-context.ts` | `wasteAccess` and the shared services of one request.                                     |
| `waste-type.service.ts`  | The company list, seeded on first use.                                                    |
| `waste.service.ts`       | Records: list, totals, page, edit, void, files, actions.                                  |
| `overview.service.ts`    | The Environment tab: each part from its own module.                                       |
| `environment.routes.ts`  | `/environment-settings`, `/projects/{id}/environment` and `/projects/{id}/waste-records`. |

## Rules worth knowing

- **Hazardous waste** needs a collector, a destination and a document number. Without a disposal
  proof it is counted as "Disposal proof missing" and never blocked (O-293).
- **A record can be changed for 7 days** by its author or `.manage`; later only files can be added.
  A mistake is voided with a reason, never deleted (O-294, triggers).
- **The type name and the hazardous mark are snapshots** on the record.
- **The overview follows each module's own access**: a part the reader may not see is left out.
- **Waste is not on the project timeline.** Every write has an audit entry.
- **Correlated subqueries write the outer column out** (`waste_record.id` through `sql.raw`): Drizzle
  leaves the table name out of a select's columns, and a bare `id` would be the inner table's.
