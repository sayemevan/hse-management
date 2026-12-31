# PLT-48 — Notification Categories, Preferences and Email Delivery

| Field    | Value                                                                                           |
| -------- | ----------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 31 — Epic 16)                                                             |
| Priority | Must                                                                                            |
| Status   | Approved                                                                                        |
| Sources  | Doc 08 §4, Doc 31; PLT-05, PLT-15, PLT-17; O-61, O-62; T-40, T-41, T-183 – T-185; O-373 – O-377 |

## Business Goal

People get the messages they need, where they notice them, and few enough that they still read them.

## User Story

As a **Supervisor**, I want to decide what comes by email, so that important things reach me when I'm not in the app.

## Description

### Categories (T-183)

Every notification type has one category in the shared registry:

| Category           | Types                                                                                                                                                                                                                 | In the app | Email by default |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------- |
| **Urgent**         | Critical and high events reported, significant spill, permit suspended or expired, emergency response started, equipment out of use                                                                                   | Always     | At once          |
| **My tasks**       | Work given to me, sent back to me or waiting for my decision: assigned, returned, changes requested, approval required, submitted, verification needed, investigation assigned, confirmation requested, sync conflict | Always     | Daily summary    |
| **Reminders**      | Everything a daily job sends about a date: due, overdue, expiring, review due, waiting too long, not recorded, the digests, low PPE stock                                                                             | Always     | Daily summary    |
| **Updates**        | What others did with records I'm part of: approved, closed, voided, cancelled, unassigned, due date changed, drill planned, equipment released, new document version                                                  | Can be off | Off              |
| **Comments**       | All `…comment_added`                                                                                                                                                                                                  | Can be off | Off              |
| **Access**         | Added to or removed from a project, role or dates changed, access ending, project status, archived, restored                                                                                                          | Always     | Off              |
| **Administration** | Account locked, user suspended or archived, permissions of a role changed                                                                                                                                             | Always     | Off              |
| **Subscription**   | Subscription reminders, trial extended                                                                                                                                                                                | Always     | See below        |
| **Reports**        | Report ready, report failed                                                                                                                                                                                           | Can be off | Off              |

The complete list of the 102 present types stands in the registry, not here. A type without a category doesn't compile.

**Emails outside these settings.** Invitation, password, registration, payment, subscription, trial and suspension emails are always sent, as today. The category Subscription therefore has no email switch: the email already exists.

### Preferences

**Profile → Notifications**: one row per category, two choices.

- **In the app**: on or off, where the table says "Can be off".
- **Email**: at once, daily summary, or off.

Each row shows "Company default" until the person changes it. **Back to company defaults** clears all changes.

Holders of `company.settings.edit` set the defaults on **Settings → Preferences**, with the same rows.

### Email delivery (T-184)

| `email_state` | Meaning                                                                      |
| ------------- | ---------------------------------------------------------------------------- |
| `waiting`     | New. The job hasn't looked at it                                             |
| `for_summary` | Belongs in the next daily summary                                            |
| `sent`        | Went into an email                                                           |
| `skipped`     | No email: switched off, already read, no access, or older than the migration |

Every 15 minutes the job takes the waiting rows of companies in operation, reads the preferences and the access **at that moment**, and decides. The daily summary runs after the daily reminder jobs.

## Actors

Every company user; holders of `company.settings.edit`; the jobs.

## Preconditions

- The company is in operation (T-179). Read-only companies still get emails.

## User Flow

1. **Profile → Notifications** → **Comments** → Email: daily summary → saved at once.
2. The next morning the summary has a part "Comments".

## Functional Requirements

The system shall:

1. Hold for every type in one shared registry: category, the permission and target used by "open" today, and the sentence key.
2. Work out a preference as: own choice, else company default, else the table above.
3. When a category is off in the app, still store the notification, marked as read and hidden from the bell. It appears in the history under "All, also hidden".
4. Decide about email at sending time: skip what is read, what the person may no longer open, and people who aren't active.
5. Put several urgent notifications of one run into one email.
6. Write the outbox email and the new states in one batch. A second run finds nothing to do.
7. Send at most **10 "at once" emails per person per day**; the rest goes into the summary.
8. Send at most one summary per person per day, in the reader's language.
9. Mark every notification older than the migration as `skipped`.
10. Move the sentences to the shared package without changing one (T-185).

## Validation Rules

| Field    | Rule                                             | Message                                    |
| -------- | ------------------------------------------------ | ------------------------------------------ |
| Category | Known                                            | `422 VALIDATION_FAILED`                    |
| In app   | Can't be off for a category marked "Always"      | "These notifications can't be turned off." |
| Email    | `instant`, `daily`, `off`; none for Subscription | `422 VALIDATION_FAILED`                    |

## Permission Rules

Own preferences: signed in, also in a read-only company. Defaults: `company.settings.edit`.

## Database Impact

- `notification_preference`: `user_id`, `category`, `in_app` (nullable), `email` (nullable), `updated_at`. Unique per user and category.
- `company_notification_default`: the same with `company_id`, and audit columns.
- `notification.email_state`, with an index (`email_state`, `created_at`).

## API Requirements

- `GET /me/notification-preferences` → `[{ category, inApp, email, source: 'own' | 'company' | 'platform', canTurnOff, hasEmail }]`.
- `PUT /me/notification-preferences` `{ items: [{ category, inApp?, email? }] }`; `null` clears a choice.
- `GET`, `PUT /company/notification-defaults`.

## UI Requirements

- Each category has one sentence with examples in both languages.
- On a phone one card per category; the choices are at least 48 px high.
- The email address stands above the list, with "Emails go to …".

## Error Handling

| Case                         | Behaviour                                                                |
| ---------------------------- | ------------------------------------------------------------------------ |
| The job fails for a person   | Their rows stay waiting; the others go on; the run counts a failure      |
| An email fails for good      | The outbox keeps the error (PLT-05). The notification remains in the app |
| The job didn't run for a day | "At once" rows older than 24 hours go into the summary                   |

## Notifications

This enabler defines them.

## Audit Requirements

`company.notification_defaults.updated` with old and new values. Own preferences aren't audited.

## Acceptance Criteria

- A change of the company default reaches everyone who hasn't chosen, and nobody else.
- A notification read in the app within 15 minutes causes no email.
- After losing access to a project, nothing about it is emailed.
- The first run after the migration sends nothing about the past.
- All present notifications read the same as before, in both languages.

## Test Scenarios

- **Positive:** each category and choice; both languages; 11 urgent notifications in a day; a grouped comment notification.
- **Negative:** suspended user; suspended company; job run twice at once; another user's preferences; an unknown category; switching off Urgent in the app.

## Future Improvements

Push messages (Q-27); quiet hours; muting one project; one-click unsubscribe in the email.
