# US-082 — Manage Users

| Field    | Value                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 14 — Administration (Doc 14)                                                                                   |
| Priority | Must                                                                                                                |
| Status   | Done (accepted 2026-12-31)                                                                                          |
| Sources  | Doc 07 §13, §16; Doc 16 "Suspended users cannot log in"; US-006, US-008; T-175 – T-177; O-355 – O-358, O-360, O-361 |

## Business Goal

When somebody leaves the company or loses a phone, their access ends the same minute. Their work stays, with their name on it.

## User Story

As a **Company Administrator**, I want to suspend or archive a user, so that people who no longer work for us can't see our data.

## Description

The users list gets filters. The user page gets a status and the actions that fit it.

| Status             | Meaning             | Can sign in | Uses a seat | Actions                 |
| ------------------ | ------------------- | ----------- | ----------- | ----------------------- |
| Active             | Works normally      | Yes         | Yes         | Suspend, Archive        |
| Invitation pending | Hasn't accepted yet | No          | Yes         | Resend, Cancel (US-006) |
| Suspended          | Stopped for now     | No          | Yes         | Reactivate, Archive     |
| Archived           | Has left            | No          | No          | Restore                 |

"Temporarily locked" after failed sign-ins isn't a status. It is shown beside **Active** and ends by itself (US-115).

**What archiving does besides:** ends all project roles today, removes the link to the workforce profile, and frees the email address (O-356). The workforce profile itself doesn't change. Restoring brings back the account with its company role. Project roles and the link are given again by hand.

## Actors

Holders of `users.status.change`; holders of `users.view` (read).

## Preconditions

- Signed in on the company's subdomain.
- The target is a user of this company.

## User Flow

1. **Settings → Users** → filter **Active** → Omar Khalid.
2. **Suspend** → "Omar will be signed out everywhere and can't sign in. 3 open actions and 1 inspection are assigned to Omar." with links to them. Reason: "Left the project" → **Suspend**.
3. The page shows **Suspended** with the reason, who did it and when.
4. Omar's phone, still open, goes to the sign-in page at the next tap. After the correct password: "Your account is not active. Contact your company administrator."
5. **Reactivate** → Omar signs in with the same password and has the same roles.

## Functional Requirements

The system shall:

1. Filter the list by status, company role and project, and search by name and email as today. Default: everyone except archived.
2. Show a table from 1024 px and cards below: name, email, company role, projects, status, last sign-in.
3. Suspend an active user. In one batch: status, reason, all sessions ended (`admin`), open reset links cancelled, audit entry (T-175).
4. Reactivate a suspended user and clear failed sign-ins.
5. Archive an active or suspended user. In the batch of FR-3 also: project roles ended, workforce link removed, email freed and kept in `archived_email`.
6. Restore an archived user if their address is unused and the plan has a free seat. They get the status Active and must set a new password with a link that is sent to them.
7. Count the person's open work before suspending or archiving: actions they own, inspections assigned to them, investigations they lead. Counted by each module.
8. Refuse to act on oneself, on the last active Company Administrator (T-176) and on somebody with more company permissions than the caller holds (T-177).
9. Edit name and phone of a user of the company (O-361).
10. Refuse a change when the status has changed since the page was loaded.
11. Leave suspended and archived people out of every picker, and out of new notifications and emails. Records keep their name; archived people are marked "(former user)" as on the timeline.

## Validation Rules

| Field  | Rule                                                                     | Message           |
| ------ | ------------------------------------------------------------------------ | ----------------- |
| Reason | Required for suspend and archive, 3 – 300 characters. Optional otherwise | "Enter a reason." |
| Name   | 2 – 100 characters                                                       | As on the profile |
| Phone  | As on the profile                                                        | As on the profile |

The reason is visible to holders of `users.view` and in the audit log. The dialog says so.

## Permission Rules

`users.view` to see; `users.status.change` for every change, plus FR-8. The company role is still changed with `users.roles.assign` (US-008).

## Database Impact

`user`: `status_reason`, `status_changed_at`, `status_changed_by`, `archived_email` (all nullable). No row is deleted.

## API Requirements

- `GET /users?status=&role=&project=&search=&page=` → as today, plus `lockedUntil` for holders of `users.access.reset`.
- `GET /users/{id}` → plus `status`, `statusReason`, `statusChangedAt`, `statusChangedBy`, `actions` (what this reader may do). Archived users are found too.
- `GET /users/{id}/open-work` → `{ actions, inspections, investigations }`, each a number and a link.
- `POST /users/{id}/suspend`, `…/archive` `{ reason, expectedStatus }`; `…/reactivate`, `…/restore` `{ expectedStatus }`.
- `PATCH /users/{id}` `{ fullName?, phone? }`.

## UI Requirements

- The consequence is written in the dialog, not only "Are you sure?".
- Status as a word with an icon, never by colour alone.
- Actions that aren't allowed are hidden. For the last administrator the page says why: "Make someone else Company Administrator first."
- Full screen dialog on a phone; emails in `<bdi dir="ltr">`.

## Error Handling

| Case                        | Response                                                                     |
| --------------------------- | ---------------------------------------------------------------------------- |
| Status changed meanwhile    | `409 USER_STATUS_CONFLICT` with the present status                           |
| Oneself                     | `409 CANNOT_ACT_ON_SELF`                                                     |
| Last active administrator   | The error US-008 uses                                                        |
| More rights than the caller | `403 USER_HAS_MORE_RIGHTS`                                                   |
| Address used again          | `409 EMAIL_TAKEN_SINCE`: "This address is used by another account."          |
| No free seat                | `PLAN_LIMIT_REACHED`                                                         |
| Counting open work fails    | The dialog says "Open work couldn't be loaded". Suspending is still possible |

## Notifications

None to the person: they can't open the app. Other Company Administrators get `user.suspended` or `user.archived` in the app.

## Audit Requirements

`user.suspended`, `user.reactivated`, `user.archived`, `user.restored` with the reason and the number of ended sessions; `user.details.updated` with old and new values. Ended project roles use the existing action.

## Acceptance Criteria

- The next request of a suspended person is refused, in every open browser.
- A reactivated person signs in with the same password and has the same roles.
- After archiving, the seat is free and the same address can be invited, also by another company.
- Two administrators who suspend each other at the same moment: one succeeds.
- An HSE Manager with `users.status.change` can suspend a Worker and can't suspend a Company Administrator.
- Suspending works in a read-only company.
- Records created by an archived person still show their name.

## Test Scenarios

- **Positive:** every status change; filters; open work of each module; restore with a free seat.
- **Negative:** oneself; last administrator, also when a second one is suspended or only invited; another company's user; pending invitation; address taken meanwhile; full plan; stale page; reset link and refresh token from before the suspension.

## Future Improvements

Reassign open work in one step; suspend on a set date; import users from a file.
