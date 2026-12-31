# US-115 — Password Reset, Unlock and Sign-out by an Administrator

| Field    | Value                                                                              |
| -------- | ---------------------------------------------------------------------------------- |
| Epic     | Epic 14 — Administration (new story, O-353)                                        |
| Priority | Must                                                                               |
| Status   | Done (accepted 2026-12-31)                                                         |
| Sources  | D-04, D-05; US-002, US-003, US-005, US-010; T-16, T-21, T-175, T-177; O-359, O-360 |

## Business Goal

A locked-out supervisor is back at work in a minute. A stolen phone is harmless in a minute.

## User Story

As a **Company Administrator**, I want to unlock an account, send a reset link and sign a user out, so that I can help colleagues without asking the platform's support.

## Description

The user page gets a **Security** section: last sign-in, a lock with its remaining time, and the signed-in devices.

| Action                | What happens                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| **Unlock**            | Ends the 15-minute lock and sets failed sign-ins to 0. The password stays.                      |
| **Send reset link**   | The person gets the email of US-002. The administrator sees neither the link nor a password.    |
| Option in that dialog | **Block the current password and sign out everywhere.** Only the link lets the person in again. |
| **Sign out**          | Ends one device, or all of them. The password stays.                                            |

## Actors

Holders of `users.access.reset`.

## Preconditions

- The target is an **active** user of this company. T-177 applies to them. Not oneself: the profile has these functions.

## User Flow

1. A supervisor calls: "The app says my account is locked."
2. The administrator opens the notification "Account locked" → the user page: "Temporarily locked, 12 minutes left" → **Unlock**.
3. The supervisor doesn't remember the password → **Send reset link** → "Link sent to s•••@example.com. It works for 1 hour."

## Functional Requirements

The system shall:

1. Show the lock only while it is running.
2. Unlock with one confirmation. An already ended lock counts as success.
3. Send the reset link with the existing service, template and lifetime (1 hour). A new link cancels older ones.
4. Allow **5 links per user per hour** from administrators, counted apart from the 3 that the person can ask for.
5. With the option: replace the password by a value that never matches, end all sessions and send the link, in one batch.
6. List active sessions: device, browser, last activity. The IP address isn't shown.
7. End one or all sessions with reason `admin`.
8. Tell the person by email about FR-5: "An administrator of your company has blocked your password." It is the same email as the link, not a second one.

## Validation Rules

None besides the ids.

## Permission Rules

`users.access.reset`, with `users.view` for the page. Works in a read-only company (O-360).

## Database Impact

None. Existing columns and tables.

## API Requirements

- `POST /users/{id}/unlock` → `204`.
- `POST /users/{id}/password-reset` `{ blockCurrent: boolean }` → `202 { sentTo }`, masked.
- `GET /users/{id}/sessions` → `[{ id, deviceLabel, browser, lastActivityAt }]`.
- `DELETE /users/{id}/sessions/{sessionId}`, `DELETE /users/{id}/sessions` → `204`.

## UI Requirements

- The option is off by default. It has one line of explanation: "Use this if the phone or the password was stolen."
- The remaining minutes count down without reloading.

## Error Handling

| Case                                | Response                                                     |
| ----------------------------------- | ------------------------------------------------------------ |
| Suspended, archived or invited user | `409 USER_STATUS_CONFLICT`                                   |
| More than 5 links in an hour        | `429 RATE_LIMITED`                                           |
| Email can't be sent                 | The page says "Sending" was accepted; the outbox tries again |
| More rights than the caller         | `403 USER_HAS_MORE_RIGHTS`                                   |

If the email never arrives after FR-5, the administrator sends another link. Nobody can sign in with the old password.

## Notifications

The existing `user.locked` notification opens the user page. No new one.

## Audit Requirements

`auth.account.unlocked`; `auth.password_reset.sent_by_admin` with `{ blockCurrent, sessionsEnded }`; `auth.session.revoked` with reason `admin`. The administrator is the actor. Links and tokens are never recorded.

## Acceptance Criteria

- After **Unlock** the correct password works at once.
- The administrator never sees a password, a link or a token, also not in the network answers.
- With the option, the old password and all old sessions are refused before the email is opened.
- Without the option, the person stays signed in and the old password works until they choose a new one.
- "Forgot password" still answers the same for known and unknown addresses.

## Test Scenarios

- **Positive:** unlock, reset with and without the option, one and all sessions, both email languages.
- **Negative:** oneself; an administrator by a non-administrator; another company; a session of another user in the address; the sixth link; a link from before; a suspended user.

## Future Improvements

Two-step sign-in, and its reset; email about a sign-in from a new device (O-8).
