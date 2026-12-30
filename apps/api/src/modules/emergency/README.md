# Emergency module (Sprint 16: PLT-42, US-106 – US-110)

Emergency contacts, one approved response plan per project, drills and response logs. "Preparation
saves lives" (Doc 28). **The app is not an alarm**: every screen says so.

| File                     | What it does                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| `emergency.schema.ts`    | Contacts, plan revisions, drills, participants, improvements, responses, entries, files. |
| `emergency-context.ts`   | `emergencyAccess`, version guard, audit, history and timeline, files, who to notify.     |
| `overview.service.ts`    | The Emergency tab, the offline pack and the equipment list.                              |
| `contact.service.ts`     | The call list: add, order, copy from another project.                                    |
| `plan.service.ts`        | Revisions, submit, return, approve, confirm; which revision was in force at a moment.    |
| `record.service.ts`      | What drills and responses share: improvements, their actions and files.                  |
| `drill.service.ts`       | Planning, roll call, results, closing, next due dates.                                   |
| `response.service.ts`    | Response logs and their append-only entries.                                             |
| `due.job.ts`             | Daily `emergency.due`: drills due, not recorded or overdue, plan reviews.                |
| `emergency-directory.ts` | What the notifications module may know.                                                  |
| `emergency.routes.ts`    | `/projects/{id}/emergency`.                                                              |

## Rules worth knowing

- **Emergency equipment is equipment** (T-146): items of categories marked `emergency`. This module
  has no table for it.
- **One open and one approved revision.** Approving supersedes the earlier one in the same batch.
  Nobody approves a plan they wrote or edited, except a company-wide role when nobody else can.
- **Who runs a drill**: its coordinator and observers with `.record`, and `.manage` holders. Only
  `.manage` changes the coordinator or observers.
- **Planned and cancelled drills** are hidden from readers. The crew lookup answers 403 to people who
  don't run the drill.
- **Response logs** answer 404 without `.responses.view` or `.record`. A linked safety event the
  reader can't open is named without its id.
- **Closing** needs every improvement to have an action or a reason for none. Raising an action
  clears the reason; an improvement with an action can't be removed.
- **Closed is final** and log entries are append-only (triggers). A correction is a new entry.
- **Offline**: reading only. The `project-emergency` pack holds contacts and the approved plan.
- **Participant rows are inserted five at a time**: D1 allows 100 variables per statement.
- **Every write also has a history entry**; no page shows it per record yet.
