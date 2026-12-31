# Platform services

Shared services used by every module (Master Rules §5–9, Product Book Doc 01 §6, Doc 32):
audit log, file storage (R2), notification, comments, activity timeline, search, report export, workflow.

Empty in Sprint 0; built just before the first module that needs each one (see `docs/05_SPRINT_PLAN.md`).

| Service                   | Since    | Use                                                                                                                                                                        |
| ------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit-log`               | Sprint 1 | `AuditLogService.entry()` in the change's `UnitOfWork`.                                                                                                                    |
| `email`, `one-time-token` | Sprint 2 | Outbox emails and single-use links.                                                                                                                                        |
| `file-storage`            | Sprint 3 | R2 files with categories.                                                                                                                                                  |
| `jobs`, `reminders`       | Sprint 4 | Daily jobs; `ReminderService.sendOnce()` (emails and other statements, once per key).                                                                                      |
| `notification`            | Sprint 6 | `NotificationService.entries(event)` in the change's `UnitOfWork`; add new types to `NOTIFICATION_TYPES` in the shared package and their sentence to the web translations. |
| `activity`                | Sprint 6 | `ActivityService.entry(event)` in the change's `UnitOfWork`; add new actions to `ACTIVITY_ACTIONS`. Append-only.                                                           |

Sprint 7: `activity` also serves one record's history (`listForEntity`, the workforce profile History tab); `file-storage` has three workforce categories that only the workforce routes serve (`MODULE_SERVED_CATEGORIES`, T-49).
| `comment` | Sprint 8 | `CommentService.list / add / edit` with a `CommentTarget` the module loads with its own access checks; the module mounts the routes under its record (T-63). Never deleted. |

Sprint 8: `notification` also groups repeated events (`groupedEntries`: one unread notification per record, counted); `activity` entries accept `occurredAt` so several entries of one change keep their order.
| `sync` | Sprint 9 | `idempotent({ read, companyIdOf })` on offline-capable write routes and `IdempotencyService.record(claim, …)` in the change's `UnitOfWork` (T-69). `registerSyncEntity` for record types that change offline; `SyncConflictService.detect` when `baseVersion` is stale, `resolve` for the user's choice (T-70, D-20). `offlineMetaOf` / `offlineAudit` for capture times and device ids. |

Sprint 9: `file-storage` has the development-only category `sync_probe_photo`.
| `dashboard` | Sprint 18 | `registerDashboardSource` in a module's `index.ts`: its figures, what waits for a person, the coming days and counts per month (T-171). Statements that join tables give columns of the same name an alias: a D1 batch merges them. |
| `reporting` | Sprint 18 | `registerReport` in a module's `index.ts`: a list report or the report of one record, as a `ReportDocument` (T-164). The engine makes the HTML, reduces the photos and has the PDF printed. Join names, numbers and dates with `reportWords` (`byAt`, `list`), so that a Latin name in an Arabic line doesn't change the order. List reports use `listWords`, `allRows` (pages of 1,000 by id) and `ReportMonths` (`list-report.ts`): read lean rows once and count them in TypeScript, so that figures, charts and tables of one report agree. Content that depends on another permission goes in `needs`. `reportXlsx` writes the same document as an Excel file (T-168): every text as text, never a formula. `listExport` makes the export of a list from the list's own rows and order (US-070). |

One implementation per concern: modules must never build their own.
