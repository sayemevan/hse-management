# Audit module (Sprint 19: PLT-47)

Reads the audit log for a company's page and for the platform's. Writing stays in `src/platform/audit-log`.

| File                    | What it does                                                         |
| ----------------------- | -------------------------------------------------------------------- |
| `audit-page.service.ts` | Pages by cursor, names of people, records, projects and companies.   |
| `audit-values.ts`       | Old and new values side by side, by the rule of each action.         |
| `audit.routes.ts`       | `/audit-log`, `/platform/audit-log`.                                 |

## Rules worth knowing

- **A new audit action needs an entry in the registry** (`packages/shared/src/audit/audit-registry.ts`):
  its group, and which fields may be shown (`open`, a list, or `hidden`). It also needs its name in
  `auditLog.actions` of both message files. Tests fail otherwise.
- **A field that isn't listed is masked**: the page says that it changed, not what it was. Medical,
  contact and witness texts never leave the server.
- **A record's label** comes from the search sources, which apply their module's own visibility rule. A
  reader who may not open the record sees its type only.
- **The platform's log** has platform entries and the security and subscription entries of companies.
  It names no user of a company and no work record.
- **Opening the log is recorded** (`audit.viewed`), once per person and hour.
