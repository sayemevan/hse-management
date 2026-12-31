# Calendar module (Sprint 19: US-118)

Day, week and month of what is planned, due or expiring. It owns no table.

| File                  | What it does                                                       |
| --------------------- | ------------------------------------------------------------------ |
| `calendar.service.ts` | Chooses the projects and the scope, asks every source, adds links. |
| `calendar.routes.ts`  | `/calendar/days`, `/calendar/entries`.                             |

## Rules worth knowing

- **This module finds nothing itself.** Each module registers a source (`src/platform/calendar`) in a
  `*-calendar.ts` file, with the conditions of its own list. A test compares every type with its list
  for all 13 roles, and the counts with the entries.
- **"Next 7 days"** on the project dashboard uses the same conditions. Change them in one place only.
- **Days are cut in the company's time zone.** A permit over midnight stands on both days.
- **A new path** needs its line in the tenant middleware list of `src/routes/index.ts`.
- **A source that fails** is named in `unavailable`; the others are shown.
