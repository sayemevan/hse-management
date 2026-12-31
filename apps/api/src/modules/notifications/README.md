# Notifications (PLT-17, PLT-48, US-071, US-072)

The notification center, the preferences and the emails. The table and its rules are in
`platform/notification`; what a type means (category, target, sentence) is in the shared package.

| File                            | What it does                                                               |
| ------------------------------- | -------------------------------------------------------------------------- |
| `notification.routes.ts`        | `/notifications`: list, bell, count, marking, open.                        |
| `preference.routes.ts`          | `/me/notification-preferences`, `/company/notification-defaults`.          |
| `notification-access.ts`        | Where a notification leads and whether the reader may go there now (T-41). |
| `email.job.ts`                  | Every 15 minutes: who has something to be emailed.                         |
| `notification-email.service.ts` | One person's emails: at once, or in the daily summary.                     |

## Rules worth knowing

- **Modules never send emails for a notification.** They write it; the job reads preferences and access when
  it makes the email (T-184).
- **The emails and the new states are one batch.** A second run finds nothing; a run at the same moment fails as
  a whole.
- **A new type** needs an entry in `NOTIFICATION_REGISTRY` and a text in both languages, or it doesn't compile.
- **"Urgent"** is said only of the category Urgent, also when somebody wants others at once.
