# Sprint 19 — Administration, Notifications & Calendar

**Status: DONE — accepted by the Product Owner on 2026-12-31**, in three parts (D-89, D-90, D-91). The first email through Resend is sent at the first deployment. Specs approved by the Product Owner on 2026-12-31 (D-87), with technical decisions T-175 to T-191 and the proposed answers to open points O-352 to O-387 (D-88). O-382 answers **Q-30** (Hijri calendar).

## Goal

Three parts, built in this order:

1. **Administration.** A Company Administrator can stop a leaver's access at once, help a locked-out colleague, and see who did what. The System Owner can extend a trial and suspend a company.
2. **Notifications.** Important things reach people by email too, and everyone decides what they want to receive. Documents get an expiry date.
3. **Calendar and activity center.** "What is coming?" and "what happened?" on one page each, across all projects.

## Scope

| ID     | Title                                                   | Type             | Part | Spec                                         |
| ------ | ------------------------------------------------------- | ---------------- | ---- | -------------------------------------------- |
| US-082 | Manage users: edit, suspend, archive, restore           | User story       | 1    | [US-082](US-082-manage-users.md)             |
| US-115 | Password reset, unlock and sign-out by an administrator | User story (new) | 1    | [US-115](US-115-reset-and-unlock.md)         |
| US-083 | Manage roles: who holds a role                          | User story       | 1    | [US-083](US-083-manage-roles.md)             |
| US-084 | Manage permissions: history of changes                  | User story       | 1    | [US-084](US-084-manage-permissions.md)       |
| PLT-47 | Audit log page, for companies and for the platform      | Enabler          | 1    | [PLT-47](PLT-47-audit-log-page.md)           |
| US-116 | Extend a trial                                          | User story (new) | 1    | [US-116](US-116-extend-trial.md)             |
| US-117 | Suspend a company                                       | User story (new) | 1    | [US-117](US-117-suspend-company.md)          |
| US-085 | System settings: settings page, plan prices             | User story       | 1    | [US-085](US-085-system-settings.md)          |
| PLT-48 | Notification categories, preferences and email delivery | Enabler          | 2    | [PLT-48](PLT-48-notification-preferences.md) |
| US-071 | Notification center                                     | User story       | 2    | [US-071](US-071-notification-center.md)      |
| US-072 | Email notifications                                     | User story       | 2    | [US-072](US-072-email-notifications.md)      |
| US-073 | Due date reminders                                      | User story       | 2    | [US-073](US-073-due-date-reminders.md)       |
| US-074 | Expiry reminders, with document expiry                  | User story       | 2    | [US-074](US-074-expiry-reminders.md)         |
| US-119 | Activity center                                         | User story (new) | 3    | [US-119](US-119-activity-center.md)          |
| US-118 | Calendar                                                | User story (new) | 3    | [US-118](US-118-calendar.md)                 |

**Thirteen user stories and two enablers.** That is above the usual 5 – 10 stories. Much of US-071, US-073, US-074, US-083 and US-084 already exists. Each part can be delivered alone (O-352).

**Out of scope:**

- Push, SMS, WhatsApp, Teams and Slack (Doc 31 "Out of Scope").
- Custom roles (O-44), and deleting a user for good (O-355).
- Changing a user's email address (O-361).
- Creating or moving records from the calendar; calendar subscriptions (O-383).
- Exporting the audit log (O-372).
- The items in [Set aside again](#set-aside-again-o-385).

## Set aside for Sprint 19 by earlier sprints

| From                           | Item                                             | Here                        |
| ------------------------------ | ------------------------------------------------ | --------------------------- |
| Sprint 3, Sprint 5             | Suspend and archive users                        | US-082                      |
| Sprint 3 (US-006)              | Users as a table on wide screens                 | US-082                      |
| US-005, US-010                 | Administrator resets a password, ends sessions   | US-115                      |
| D-05, Sprint 1                 | Administrator unlocks early                      | US-115                      |
| O-38, PLT-10, PLT-14           | Extend a trial by hand                           | US-116                      |
| Sprint 4, PLT-14               | Suspend a company by hand                        | US-117                      |
| Sprint 4                       | Edit plans and prices                            | US-085, prices only (O-367) |
| PLT-01                         | Audit log page                                   | PLT-47                      |
| O-61, O-62, O-114, PLT-15      | Email copies, preferences, opt-out               | PLT-48, US-072              |
| US-017                         | Reminder when a project's completion date passes | US-073                      |
| Sprint 17                      | Document expiry reminders                        | US-074                      |
| PLT-40, US-097, PLT-42, US-109 | Equipment and drills in a calendar               | US-118                      |
| PLT-18                         | Company-wide activity center                     | US-119                      |

### Set aside again (O-385)

| From             | Item                                      | Why not now                                                              |
| ---------------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| O-25             | Profile picture                           | Nothing depends on it. Initials work.                                    |
| O-99             | Company-defined action types              | Changes reports and filters of six modules. Needs its own story.         |
| PLT-22           | @mentions in comments                     | Needs a people picker in every comment box.                              |
| PLT-30, Sprint 9 | Company view of sync conflicts            | Only the author can resolve one. Unsent items are unknown to the server. |
| PLT-20           | Company-set warning window, weekly digest | The daily digest of US-072 comes first.                                  |
| PLT-14 (O-363)   | Credits, extra time for paying companies  | Belongs with invoicing (F-10).                                           |
| PLT-09           | "Run now" for background jobs             | Jobs repeat daily by themselves. An operator has `npm run job:run`.      |
| US-018           | Retention rules                           | Wait for the data-protection answer (Q-05).                              |

## Decisions applied

D-04 (sessions), D-05 (lock, early unlock), D-08 (one company per user), D-18 and D-30 (read-only mode), D-21 (user's language), D-29 (trial), D-33 (Resend). O-1 (account state is told only after a correct password), O-24 (several administrators), O-44 (fixed roles), O-45 (company-wide roles), O-46 / T-46 ("no more than you hold"), O-54 (locked permissions), O-63 (notifications kept one year). T-22 (subscription state from dates), T-26 (reminder keys), T-35 (module boundaries), T-40 and T-41 (notifications), T-43 (timeline separate from the audit log), T-158 and T-171 (registered sources). See [PO_DECISIONS.md](../../architecture/PO_DECISIONS.md).

Acceptance criteria taken from the Product Book:

1. "Suspended users must immediately lose system access" (Doc 07 §13).
2. Users only receive notifications for records they may access (Doc 31).
3. Notifications stay in the history after they are read (Doc 31), for one year (O-63).
4. Calendar entries follow their record when it changes (Doc 31).
5. Activity and audit entries can't be changed (Doc 31, Doc 07 §16).

### Found while reading the code

- **The daily jobs of the modules don't look at the company's status.** Eight of them load companies by id only (workforce, PPE, actions, inspections, equipment, emergency, safety events, risk assessments), and the permit job doesn't check either. A suspended company would still get reminders, and from US-072 on also emails (T-179).
- **A company's status is cached for up to 5 minutes** by subdomain. Changing the status alone wouldn't stop access at once (T-178).
- **The audit log holds personal values**: emergency contacts, document numbers and medical notes are stored in old and new values. The page must not show them to everyone who may read the log (T-181).
- **Nobody can be `locked` by an administrator today.** The status exists since Sprint 1 but nothing sets it. The lock after failed sign-ins is separate (`locked_until`), and the user page doesn't show it.
- **The read-only allow-list knows exact paths and prefixes only.** `/users/{id}/suspend` needs a pattern (O-360).
- **Notification sentences live in the web app.** The API can't write them into an email yet (T-185).
- **Drafts and profile history stand in the timeline table without a project.** The activity center must not treat "no project" as "for everyone in the company" (T-190).
- **Records of a trial's reminders contain the deadline in their key**, so reminders start again by themselves after an extension.

## Technical decisions (to approve)

| ID    | Decision                                                                                                                                                                                                                                                         | Why                                                                                                                                                |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| T-175 | One **`UserAdministrationService`** in identity for suspend, reactivate, archive, restore, reset, unlock and sign-out. Status change, ending all sessions, cancelling open reset links and the audit entry are **one batch**.                                    | Access ends completely or not at all. Every request already checks the session in the database, so the next request is refused.                    |
| T-176 | "At least one active Company Administrator remains" is checked **inside the batch** by a guard statement (as T-58), not only before it.                                                                                                                          | Two administrators could suspend each other in the same second.                                                                                    |
| T-177 | Administration of a user follows T-46: the caller must hold every company permission of the **target's company role**. A Company Administrator can therefore only be managed by another one.                                                                     | A company may give `users.status.change` to an HSE Manager. That must not let them suspend the administrator.                                      |
| T-178 | Company suspension sets `company.status`, writes a `company_suspension` row and **ends all sessions of the company** in one batch, then clears the cache. **Sign-in, refresh and session checks read the company status from the database**, not from the cache. | The cache may be 5 minutes old. Sessions and sign-in decide about access, so they must not use it.                                                 |
| T-179 | One helper gives jobs the companies in operation. Suspended companies get **no reminders and no emails**. Jobs that keep records true (permit expiry, subscription dates, clean-up) still run.                                                                   | An expired permit must not look valid when the company returns.                                                                                    |
| T-180 | A trial extension only moves `trial_ends_at` and writes a `subscription_extension` row. The state follows from the dates (T-22); the existing transition code records it.                                                                                        | No second way of deciding whether a company may write.                                                                                             |
| T-181 | A **registry of audit actions**: each action has a group and a **visibility rule** for its values. Values are masked **when read**; the stored entry never changes. A test fails when an action isn't registered; an unknown action shows no values.             | 391 actions exist. New ones must be hidden until someone decides otherwise.                                                                        |
| T-182 | The audit log is read with a **cursor**, always for one company or for the platform, over at most **92 days** at a time. New index (`company_id`, `actor_user_id`, `occurred_at`).                                                                               | It is the largest table. No total count and no open-ended scans.                                                                                   |
| T-183 | Each notification type gets a **category** in the shared registry. Preferences are stored per category, and only where they **differ** from the company's default (as T-30).                                                                                     | 102 switches would help nobody. New types follow their category.                                                                                   |
| T-184 | Emails are made **from the stored notifications** by a 15-minute job, `notifications.email`, not by the modules. `notification.email_state` and the outbox row change in one batch. Existing notifications are marked as handled by the migration.               | No module changes. Preferences and access are read when the email is made. Something already read isn't emailed. Nobody gets a year of old emails. |
| T-185 | Notification sentences move to `packages/shared/src/notifications/` in both languages; the web app uses the same source. A test compares every sentence before and after the move.                                                                               | As T-173. One sentence for the app and the email.                                                                                                  |
| T-186 | `document.expires_on` belongs to the document, not to a version. "Expiring" and "expired" are computed with the shared `expiryState` (T-50).                                                                                                                     | One rule for certificates, equipment and documents.                                                                                                |
| T-187 | **One calendar engine** (`platform/calendar`) with registered sources, in the style of T-171. Sources use the module's list conditions. There is no calendar table.                                                                                              | Doc 31: entries follow the record. Nothing can be out of date, and nobody sees more than in the lists.                                             |
| T-188 | A month asks for **numbers per day and type**; a day or a week asks for the entries, in pages of 100.                                                                                                                                                            | A month over 50 projects can hold thousands of entries.                                                                                            |
| T-189 | Days are cut in the **company time zone** (T-174), weeks start on the company's first day (US-013).                                                                                                                                                              | A permit at 01:00 in Riyadh belongs to that day.                                                                                                   |
| T-190 | The activity center reads the existing timeline table with the timeline's own rule per project. Entries without a project appear only when their action is on an **explicit list**. New index (`company_id`, `occurred_at`).                                     | Drafts and personal history also have no project. They must stay hidden.                                                                           |
| T-191 | Work is delivered in three commits at least, one per part, each with its own migration and passing tests.                                                                                                                                                        | The build can stop after any part (O-352).                                                                                                         |

## Open points (to accept or change)

Points marked **PO to confirm** change what customers or administrators see.

| ID    | Question                                                                                    | Proposed answer                                                                                                                                                                                                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O-352 | It is large. One sprint or several?                                                         | **One sprint, three parts** in the order above. After each part the app is complete and can be shown to the PO.                                                                                                                                                                                                                 |
| O-353 | Doc 14 has no story for reset and unlock, trial, company suspension, calendar and activity. | Add **US-115 to US-119**.                                                                                                                                                                                                                                                                                                       |
| O-354 | US-083 and US-084: roles and permissions were built in Sprint 5 (US-008, US-009).           | They count as **delivered**, plus two small additions: who holds a role, and the history of a role's changes. No custom roles (O-44).                                                                                                                                                                                           |
| O-355 | Suspend, archive or delete? **PO to confirm.**                                              | **Suspend** = access stopped, seat kept, back at any time. **Archive** = the person has left, seat free. **No deletion**: their name stays on their records. The unused status "locked" gets no button; suspend does the same.                                                                                                  |
| O-356 | What happens to the email address of an archived user?                                      | It becomes **free**, so that another company or a new invitation can use it (D-08). The user can be restored while the address is still unused and a seat is free.                                                                                                                                                              |
| O-357 | What happens to their open work?                                                            | The dialog **shows it with links**: open actions, inspections, investigations. It doesn't block, and nothing is reassigned automatically. Reassigning many records at once is a later improvement.                                                                                                                              |
| O-358 | Who may be acted on?                                                                        | Never yourself. Never the last active Company Administrator. Never somebody with more rights than you (T-177).                                                                                                                                                                                                                  |
| O-359 | How does an administrator reset a password? **PO to confirm.**                              | They **send a link**, valid 1 hour as today. They never see or type a password. Option: **"Block the current password and sign out everywhere"**, for a stolen phone or account.                                                                                                                                                |
| O-360 | In a read-only company?                                                                     | Suspend, archive, reactivate, reset, unlock and sign-out **work**. Stopping a leaver can't wait for a payment. Restoring an archived user and editing are refused.                                                                                                                                                              |
| O-361 | Which details may an administrator edit?                                                    | **Name and phone.** Not the email address: whoever changes it could take over the account with a reset link. With a wrong address: archive and invite again.                                                                                                                                                                    |
| O-362 | How long can a trial be extended? **PO to confirm.**                                        | **1 to 30 days at a time, at most 60 extra days in total**, counted from today or from the trial's end, whichever is later. With a reason. It also works after the trial has ended, and ends read-only mode at once.                                                                                                            |
| O-363 | Extra time for a paying company?                                                            | **No.** Only a company that never had a confirmed payment. For others the System Owner confirms a payment, as today.                                                                                                                                                                                                            |
| O-364 | What does suspending a company do? **PO to confirm.**                                       | Everyone is signed out and nobody can sign in. No reminders, no emails. All data stays. It is for misuse, a legal request or a security incident. **Not for late payment**: that is read-only mode (D-18), because a suspended company can't open its payment page.                                                             |
| O-365 | What do its users see?                                                                      | "This workspace is suspended. Contact the platform's support." No reason. The reason goes by email to the Company Administrators, if the System Owner ticks that.                                                                                                                                                               |
| O-366 | Does the subscription run on while suspended?                                               | **Yes.** After the suspension is lifted, the state follows from the dates.                                                                                                                                                                                                                                                      |
| O-367 | Which plan data can be edited?                                                              | **Prices** (F-02b), monthly and yearly. A new price counts for payments submitted afterwards. Limits stay as decided (D-27, D-28). Bank details stay in the configuration (F-09): changing them in the app would be a target for fraud.                                                                                         |
| O-368 | Who reads the company's audit log? **PO to confirm.**                                       | New permission `audit.view`: Company Administrator, HSE Director and Auditor. PLT-01 named the Auditor. IP address, device and sign-in entries need `users.view` as well, which the Auditor doesn't have by default.                                                                                                            |
| O-369 | What does the System Owner see? **PO to confirm.**                                          | Platform entries, and of each company only **registration, subscription, payment, suspension and security** entries. **Not** the company's work records, documents or people.                                                                                                                                                   |
| O-370 | Personal values in the log?                                                                 | Medical, personal documents, emergency contacts, injured persons, witnesses and restricted documents show **who, what and when, but "Details hidden"** to everybody. The record itself shows them to those with the right.                                                                                                      |
| O-371 | How long is the audit log kept? **PO to confirm.**                                          | **As long as the company's data.** The database refuses deletion. A shorter period may follow from Q-05, which stays open.                                                                                                                                                                                                      |
| O-372 | Export the audit log?                                                                       | **Later.** A file keeps its content after the reader loses the right to see it. The page with its filters comes first.                                                                                                                                                                                                          |
| O-373 | Which notifications can be switched off?                                                    | Categories in [PLT-48](PLT-48-notification-preferences.md). In the app: only **Updates, Comments and Reports**. Urgent, tasks, reminders, access, administration and subscription always appear in the app. Email can be switched off for every category except Subscription; account and subscription emails stay as they are. |
| O-374 | Which emails by default? **PO to confirm: it affects the email cost.**                      | **Urgent: at once. My tasks and Reminders: one daily summary.** Everything else: none. Resend's free plan allows 100 emails a day (ADR-002); above about 80 active people that isn't enough.                                                                                                                                    |
| O-375 | When do emails leave?                                                                       | "At once" means within **15 minutes**, at most 10 such emails per person and day; the rest goes into the summary. The summary leaves after the daily reminders, about **06:00 in Riyadh**. Nothing unread: no email.                                                                                                            |
| O-376 | What stands in the email?                                                                   | The same sentence as in the app, with a link. Never injury, medical or witness details; the notifications don't contain them.                                                                                                                                                                                                   |
| O-377 | Company defaults (Doc 08 §4)?                                                               | Yes, for holders of `company.settings.edit`. A change counts for everyone who hasn't chosen themselves.                                                                                                                                                                                                                         |
| O-378 | Which due reminders are missing?                                                            | Three: **inspection planned tomorrow**, **toolbox talk tomorrow** (conductor), **project past its expected completion date**. Everything else exists.                                                                                                                                                                           |
| O-379 | How does a document expire?                                                                 | Optional date on each document. Reminders **30 days, 7 days and on the day**, as for certificates. An expired document stays open and is marked **Expired**. A new version asks for the new date.                                                                                                                               |
| O-380 | What is in the calendar?                                                                    | The **twelve types** in [US-118](US-118-calendar.md). "Training" means training that expires: the platform has no planned courses. PPE expiry is left out, there would be too many entries.                                                                                                                                     |
| O-381 | What does the calendar show first?                                                          | **Mine**, with a switch to **All my projects**. Week on a phone as a list; month on a desktop.                                                                                                                                                                                                                                  |
| O-382 | **Q-30**: Hijri dates? **PO to confirm.**                                                   | **Display only, in the calendar**: a small Umm al-Qura date beside the Gregorian one. A company setting, off by default. All input and all rules stay Gregorian.                                                                                                                                                                |
| O-383 | Add records in the calendar? Subscribe from Outlook or Google?                              | **No.** An entry opens its record. A subscription address would show company data to anyone who has it.                                                                                                                                                                                                                         |
| O-384 | Who sees the activity center?                                                               | Everyone with `projects.timeline.view` in at least one project, for those projects. Company entries (users invited, joined, suspended) need `users.view`.                                                                                                                                                                       |
| O-385 | Eight older items are not in this sprint.                                                   | Accept the table [Set aside again](#set-aside-again-o-385).                                                                                                                                                                                                                                                                     |
| O-386 | New permissions and defaults? **PO to confirm.**                                            | Three for companies, five for the platform, in the table below.                                                                                                                                                                                                                                                                 |
| O-387 | Offline?                                                                                    | All new pages are **online only**. A suspended person's device can still show pages it stored, for up to 7 days (O-118), but can't load or send anything. Unsent items stay on the device.                                                                                                                                      |

## Proposed default permissions

New permission module `audit`. ✓ = granted by default; company rows are company-editable (T-30).

| Permission                                              | Scope   | CA  | HD  | HM  | PM  | SO  | SE  | SV  | FM  | IN  | WK  | CL  | CO  | AU  |
| ------------------------------------------------------- | ------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `users.status.change` (edit, suspend, archive, restore) | company | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   |
| `users.access.reset` (reset link, unlock, sign out)     | company | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   |
| `audit.view`                                            | company | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   | ✓   |

The first two are **locked** for the Company Administrator, like `users.roles.assign` (O-54). CA Company Administrator, HD HSE Director, HM HSE Manager, PM Project Manager, SO Safety Officer, SE Site Engineer, SV Supervisor, FM Foreman, IN Inspector, WK Worker, CL Client, CO Consultant, AU Auditor.

Platform, System Owner only: `platform.companies.view`, `platform.companies.suspend`, `platform.trials.extend`, `platform.plans.edit`, `platform.audit.view`.

## Data model introduced

| Table                          | Purpose                                                                         | Spec   |
| ------------------------------ | ------------------------------------------------------------------------------- | ------ |
| `subscription_extension`       | One trial extension: old end, new end, days, reason, who, when                  | US-116 |
| `company_suspension`           | One suspension: reason, who, when, lifted by, lifted when. One open per company | US-117 |
| `notification_preference`      | A user's choice for one category, only where it differs                         | PLT-48 |
| `company_notification_default` | A company's default for one category, only where it differs                     | PLT-48 |

Changed tables:

| Table              | Change                                                                      | Spec   |
| ------------------ | --------------------------------------------------------------------------- | ------ |
| `user`             | `status_reason`, `status_changed_at`, `status_changed_by`, `archived_email` | US-082 |
| `notification`     | `email_state`; index for the job                                            | PLT-48 |
| `document`         | `expires_on`; index                                                         | US-074 |
| `company_settings` | `show_hijri_dates`                                                          | US-118 |
| `audit_log`        | Index (`company_id`, `actor_user_id`, `occurred_at`). Rows are not touched  | PLT-47 |
| `activity_entry`   | Index (`company_id`, `occurred_at`). Rows are not touched                   | US-119 |

`subscription_extension` can't be changed or deleted (triggers). In `company_suspension` only the "lifted" columns can be filled, once.

## API introduced

All under `/api/v1`, standard envelope.

| Method & path                                                                                         | Permission (scope)                              | Story  |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------ |
| `GET /users` (new filters)                                                                            | `users.view`                                    | US-082 |
| `GET /users/{id}/open-work`; `PATCH /users/{id}`                                                      | `users.status.change`                           | US-082 |
| `POST /users/{id}/suspend`, `…/reactivate`, `…/archive`, `…/restore`                                  | `users.status.change`                           | US-082 |
| `POST /users/{id}/password-reset`, `…/unlock`; `GET`, `DELETE /users/{id}/sessions`                   | `users.access.reset`                            | US-115 |
| `GET /roles/{roleCode}/holders`                                                                       | `roles.view` and `users.view`                   | US-083 |
| `GET /roles/{roleCode}/history`                                                                       | `roles.view`                                    | US-084 |
| `GET /audit-log`; `GET /audit-log/{id}`                                                               | `audit.view`                                    | PLT-47 |
| `GET /platform/audit-log`; `GET /platform/audit-log/{id}`                                             | `platform.audit.view`                           | PLT-47 |
| `GET /platform/companies`; `GET /platform/companies/{id}`                                             | `platform.companies.view`                       | US-117 |
| `POST /platform/companies/{id}/suspend`, `…/lift-suspension`                                          | `platform.companies.suspend`                    | US-117 |
| `POST /platform/companies/{id}/trial-extension`                                                       | `platform.trials.extend`                        | US-116 |
| `GET /platform/plans`; `PUT /platform/plans/{code}/prices`                                            | `platform.plans.edit`                           | US-085 |
| `GET`, `PUT /me/notification-preferences`                                                             | signed in, own                                  | PLT-48 |
| `GET`, `PUT /company/notification-defaults`                                                           | `company.settings.edit`                         | PLT-48 |
| `GET /notifications`, `POST /notifications/read-all` (new filters); `POST /notifications/{id}/unread` | signed in, own                                  | US-071 |
| `GET /activity`                                                                                       | signed in; per project `projects.timeline.view` | US-119 |
| `GET /calendar/days`, `GET /calendar/entries`                                                         | signed in; each source applies its own rule     | US-118 |

New error codes: `USER_STATUS_CONFLICT`, `CANNOT_ACT_ON_SELF`, `USER_HAS_MORE_RIGHTS`, `EMAIL_TAKEN_SINCE`, `COMPANY_SUSPENDED`, `COMPANY_STATUS_CONFLICT`, `TRIAL_NOT_EXTENDABLE`, `TRIAL_EXTENSION_LIMIT`, `PLAN_CHANGED`. The last administrator uses the existing error.

New jobs: `notifications.email` (every 15 minutes) and `documents.expiry`, `projects.due` (daily).

## Screens introduced

| Screen                                                          | Route                                                                     | Story                          |
| --------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------ |
| **Users**: filters, table on wide screens                       | `<slug>/settings/users`                                                   | US-082                         |
| **User**: status, security, open work                           | `<slug>/settings/users/{id}`                                              | US-082, US-115                 |
| **Role**: Permissions, People, History                          | `<slug>/settings/roles/{code}`                                            | US-083, US-084                 |
| **Audit log**                                                   | `<slug>/settings/audit-log`                                               | PLT-47                         |
| **Settings**: all settings pages in groups                      | `<slug>/settings`                                                         | US-085                         |
| **My notifications settings**; company defaults                 | `<slug>/profile/notifications`; `<slug>/settings/preferences`             | PLT-48                         |
| **Calendar**; **Activity**                                      | `<slug>/calendar`; `<slug>/activity`                                      | US-118, US-119                 |
| Platform: **Companies**, company page, **Plans**, **Audit log** | `/platform/companies`, `…/{id}`, `/platform/plans`, `/platform/audit-log` | US-116, US-117, US-085, PLT-47 |

## Build order

1. **Part 1, Administration**: T-179 helper → US-082 → US-115 → US-083, US-084 → PLT-47 → US-117 → US-116 → US-085. Show it to the PO.
2. **Part 2, Notifications**: PLT-48 with T-185 → US-071 → US-072 → US-074 → US-073. Show it to the PO.
3. **Part 3**: US-119 → US-118, last.

PLT-47 comes after the user stories so that their new audit actions are registered from the start.

## Definition of Done

- Every acceptance criterion in the fifteen specs passes, with the five rules under [Decisions applied](#decisions-applied) as integration tests.
- **Access ends at once**: after suspending a user, and after suspending a company with a still cached status, the next request with the old session is refused, and so are refresh, sign-in, reset and invitation links.
- **Two at the same time**: two administrators suspending each other leave exactly one active.
- **Rights test**: for each of the 13 roles, and for a role to which `users.status.change` was added, exactly the allowed targets work (T-177).
- **Other companies**: every new route with an id of another company answers `404`.
- **Audit masking**: a fixture with known medical, contact, witness and document texts; none of them appears in any answer of either audit log. Every registered audit action has a group.
- **System Owner**: no work record of a company in `/platform/audit-log`.
- **Email tests**: nothing for a read notification, a lost permission, a suspended user or a suspended company; a job run twice sends once; notifications from before the migration send nothing.
- **Sentence test**: all 102 existing notification sentences are the same after the move, in both languages (T-185).
- **Calendar agreement**: for each of the 13 roles and each type, the entries of a period equal the module's list with the same dates; the numbers per day equal the entries.
- **Activity agreement**: for each of the 13 roles, the activity center of one project equals its timeline; no draft and no personal history appears.
- **Time zones**: day and week boundaries for `Asia/Riyadh` and for a time zone with daylight saving.
- **Speed**, local runtime, Sprint 18 data plus 500,000 audit and 200,000 activity entries: a page of the audit log and of the activity center under 1 second, a calendar month under 1 second. Measured figures go in the implementation notes.
- Permission matrix test extended with the eight permissions; read-only review lists every new write; job lists include the three new jobs.
- **Regression**: existing tests pass unchanged, except those that list permissions, routes, jobs or audit actions.
- Browser check in **Arabic and English at 375 px** and at desktop width, demo company: suspend a colleague whose browser is open, reactivate them; send a reset link; unlock; archive and invite again; the audit log as administrator and as auditor; change preferences; a document that expires; calendar day, week and month; activity center. On the platform: extend a trial that has ended, suspend a company, lift it.
- Emails are read in both languages through the log sender. One is sent through Resend by hand at the first deployment.
- `npm run check` passes, apart from lint while `packages/config-eslint` is missing. Migrations apply to a fresh local D1 and on top of the Sprint 18 data.
- `03_DATABASE.md`, `04_API.md` and the READMEs of the new and changed modules are updated.

## Implementation notes: Part 1, administration, 2026-12-31

Built: US-082, US-115, US-083, US-084, PLT-47, US-117, US-116, US-085. Accepted by the PO on 2026-12-31 (D-89).

### Differences from the specs

| Item                                       | As built                                                   | Why                                                                                         |
| ------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Reason of a suspended or archived user     | Shown in the audit log, not masked                         | US-082 says it is visible there; the dialog tells the administrator so                      |
| Action filter of the audit log             | Offered after a group is chosen                            | There are about 400 action names                                                            |
| "All entries of this record"               | Shows the last 92 days up to the period shown              | One search covers at most 92 days                                                           |
| Risk matrix on the settings page           | Listed for those who may change it                         | Everybody may read the matrix (PLT-34), so the page itself has no permission                |
| Dates of a company on the platform pages   | Trial, paid and read-only dates in the company's time zone | A trial ends with a day there. In the System Owner's own zone it could read as the next day |
| Two states on the company page             | "Company" and "Subscription" are written in front          | Both can read "Active"                                                                      |
| Number of devices signed out (audit entry) | Counts what the device list shows                          | Sessions that had ended by themselves were counted too                                      |

### Checked

- **Tests**: the 13 roles as administrator, without and with `users.status.change` added, against users of all 13 roles (T-177); each settings page linked with the right it asks for; every audit action has a group, a name in both languages and a rule per field.
- **Speed** of the audit log with 500,000 entries, local runtime: 34 to 154 ms per query.
- **Browser**, demo company, desktop in English and 375 px in Arabic: suspend, reactivate, reset link, unlock, archive and invite again, role tabs, audit log as administrator and as auditor. On the platform: extend an ended trial, suspend and lift, prices, audit log.

### Not checked

- Emails were read in the log in English only. None was sent through Resend.
- Lint can't run while `packages/config-eslint` is missing.

## Implementation notes: Part 2, notifications, 2026-12-31

Built: PLT-48 with T-185, US-071, US-072, US-074, US-073. Accepted by the PO on 2026-12-31 (D-90).

### Differences from the specs

| Item                                        | As built                                                                                                                        | Why                                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Time of the daily summary                   | The 15-minute job sends it, from 03:15 UTC (06:15 in Riyadh)                                                                    | It runs after the daily reminder jobs, and a run that was missed is made up 15 minutes later |
| Two more endpoints                          | `GET /notifications/bell` and `GET /notifications/projects`                                                                     | Urgent ones first, and the projects for the filter, without loading the whole history        |
| Links in emails                             | Open `/notifications/open/{id}`                                                                                                 | Access is checked when the link is opened; signing in first keeps the link                   |
| People per run                              | At most 100 every 15 minutes, the longest waiting first                                                                         | Limit of database requests in one run. The others follow in the next run                     |
| "At once" for something that isn't urgent   | The subject is the sentence itself, without the word "Urgent"                                                                   | "Urgent" has to keep its meaning                                                             |
| Categories the spec doesn't name one by one | A rejected permit and being added to a team or as collaborator count as My tasks; workforce assignment and suspension as Access |                                                                                              |
| Comments grouped into one notification      | A new comment makes it wait for an email again                                                                                  | It is news                                                                                   |
| Project reminder                            | Up to six days late when a run was missed. Without a holder of `projects.edit` on the project, the company-wide ones get it     |                                                                                              |
| Toolbox talk reminder                       | Runs in the job `projects.due`                                                                                                  | The module had no daily job of its own                                                       |
| Expiry date on the timeline                 | A change of the date is an entry of its own, except for restricted documents                                                    |                                                                                              |
| Field name                                  | The date is called "Valid until" in the app                                                                                     | It is the last valid day (T-186)                                                             |

### Checked

- **Tests**: nothing is emailed for what was read, switched off, older than the migration, no longer accessible, or for a suspended person or company; two runs at the same moment send one email; ten "at once" emails a day; the sentences of 105 types are the same as before in both languages; days in time zones ahead of and behind UTC; every new write reviewed for read-only companies.
- **Browser**, demo company, desktop in English and 375 px in Arabic: bell, filters, mark as unread, mark all within a filter, own settings, company defaults with their audit entry, a link from an email, a document that expires and one that has expired, a new date.
- **Emails** read in the log in English, and as pages 320 px wide in both languages.

### Not checked

- No email was sent through Resend, and none was opened in a real email program.
- The load of the job with thousands of people wasn't measured.
- Lint can't run while `packages/config-eslint` is missing, and code formatting can't be checked: the shared Prettier config is missing too.

## Implementation notes: Part 3, activity center and calendar, 2026-12-31

Built: US-119, US-118. Accepted by the PO on 2026-12-31 (D-91).

### Differences from the specs

| Item                                    | As built                                                                      | Why                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| One more endpoint                       | `GET /activity/options`                                                       | Projects and groups for the filters, and whether the link is shown   |
| Entries per day in the month            | `GET /calendar/days` has `lines`, 0 to 3                                      | The desktop month shows three lines per day without a second request |
| Links                                   | An entry links to its record only if this reader may open it                  | Otherwise the link would end on "not found"                          |
| Investigations                          | Not shown to someone who only reported the event                              | They don't see the investigation in the app either (O-167)           |
| Own medical check                       | A person sees the expiry of their own, also without `workforce.personal.view` | It is their own record (O-85)                                        |
| Workers and equipment without a project | Shown to those with the company-wide right when no project is chosen          | They stand in the same lists                                         |
| "Next 7 days" on the project dashboard  | Leaves out inactive workers, and cancelled and rejected permits               | It uses the calendar's conditions now (T-188)                        |
| This week on the phone                  | Starts with today; the earlier days follow                                    | "Today first"                                                        |
| Go to a date                            | A date field next to **Today**                                                | Five years back is too far for the arrows                            |

### Checked

- **Tests**: for the 13 roles the calendar equals the modules' lists and the activity center equals the timelines; the numbers per day equal the entries; permits over midnight; daylight saving; a day with 150 entries; a source that fails; another company and archived projects; Hijri dates of 2026 and 2027.
- **Speed**, local runtime, 50 projects, 10,000 records of each main type and 200,000 activities: month 132 ms, entries 71 to 92 ms, activity center 31 ms.
- **Browser**, demo company, desktop in English and 375 px in both languages: day, week, month, filters, Back, arrow keys and Enter, Hijri dates on and off, links from the home screen and the project, the message when loading fails, activity with grouped entries and user entries.

### Not checked

- The message "The calendar needs a connection." wasn't seen in the browser: the test browser can't be taken offline.
- No reading with a screen reader program.
- Lint and code formatting, for the same reason as in Part 2.
