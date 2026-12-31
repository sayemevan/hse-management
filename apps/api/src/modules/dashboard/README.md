# Dashboard module (Sprint 18: PLT-46, US-064, US-065)

My day, the projects overview and the project dashboard. It owns no table.

| File                   | What it does                                                       |
| ---------------------- | ------------------------------------------------------------------ |
| `dashboard.service.ts` | Chooses the projects, asks every source, orders and adds up.       |
| `dashboard.routes.ts`  | `/dashboard/me`, `/dashboard/company`, `/projects/{id}/dashboard`. |

## Rules worth knowing

- **This module counts nothing itself.** Each module registers a source (`src/platform/dashboard`)
  that uses the conditions of its own lists. A test compares every tile with its list for all 13 roles.
- **One D1 batch per dashboard**, whatever the number of projects. If it fails, the statements run one
  by one, and the module that failed is named in `unavailable`.
- **`null` is not zero**: it means the reader may not open that list in that project.
- **Archived projects** never count.
