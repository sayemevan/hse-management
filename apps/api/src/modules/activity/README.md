# Activity center module (Sprint 19: US-119)

What happened in all projects of a reader, newest first. It owns no table: entries are written by
`src/platform/activity`.

| File                         | What it does                                                |
| ---------------------------- | ----------------------------------------------------------- |
| `activity-center.service.ts` | Chooses projects and groups for the reader, filters, pages. |
| `activity.routes.ts`         | `/activity`, `/activity/options`.                           |

## Rules worth knowing

- **The project timeline decides what is visible** (`modules/project/timeline.ts`), here too. A test
  compares both for all 13 roles.
- **Entries about users** (group `users`) belong to the company, not to a project.
- **Paging** goes by time and id, so two entries in the same millisecond are neither lost nor doubled.
