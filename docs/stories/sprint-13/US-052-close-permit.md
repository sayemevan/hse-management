# US-052 — Close Permit

| Field    | Value                                                                                                                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 07 — Permit Engine (Doc 14; Doc 21 "Epic 06", O-206)                                                                                                                                               |
| Priority | Must                                                                                                                                                                                                    |
| Status   | Approved                                                                                                                                                                                                |
| Sources  | Product Book Doc 12 §2 "Permit Closure", §6, §12, §16 "Closed permits become read-only"; Doc 21 "Complete Work", "Close Permit", business rules; T-105, T-107, T-108, T-113; O-207, O-219, O-220, O-227 |

## Business Goal

Work ends with the site handed back safe — tools out, isolations removed, fire watch done — and with a permanent record of it; a permit that ran out without being closed is visible as such and still gets its hand-back (Doc 12 §2 "Permit Closure → Archive", §12).

## User Story

As a **Supervisor**, I want to close a hot work permit once the fire watch is over and the area is inspected, recording the hand-back checks, so that the permit is no longer in force and the site knows the area is safe.

## Description

**Request closure** (Active; requester or person in charge): note (optional, up to 1,000) → label "Closure requested", `.control` holders notified (`permit.closure_requested`). Work is considered finished by the crew; the permit is still in force until closed.

**Close** (`.control`; Active — suspended or not — or **Expired** as close-out): the **Closure checks** of the pinned version (occasion `closure`), closure readiness (T-108), and a closing note (optional, up to 1,000). → **Closed** (`closed_at/by`). The permit is **read-only** (trigger, Doc 12 §16): content, crew, files, links, comments locked (O-227). Actions can still be raised from it (T-113). The page shows "Closed by … at 16:42 · area handed back".

**Close-out after expiry** (O-207): an **Expired** permit shows "Expired — not closed. Hand-back required" to the person in charge and `.control` holders, and on the register count "Expired, not closed". Closing it records the same checks; the permit becomes Closed with `expired_at` kept and is shown as "**Expired, closed out**".

**Automatic expiry** (T-107, O-220): `permit.expiring` once at the template's notice time; at `ends_at` the permit is effectively Expired immediately and stored as Expired by the next 15-minute run; `permit.expired` once. Expired permits are **not in force**, can't be activated, resumed or extended, and accept only close-out, comments and actions.

**Cancel** of an Approved permit that is no longer needed (`.manage`, reason) is in PLT-36; it is not a closure.

## Actors

Persons in charge and requesters (request closure), issuers (`.control`, close), the system (expiry).

## Preconditions

- Close: Active or Expired; not Cancelled or Rejected; caller holds `.control`. On Hold projects allowed (O-224); Closed and Archived projects read-only.

## User Flow

1. 16:00 — welding done. Site Engineer → **Request closure**: "Welding complete; fire watch running until 16:30".
2. 16:35 — Supervisor → **Close** → "Fire watch kept 30 min after work: Yes", "Area inspected, no smouldering: Yes" → Closed.
3. Another permit, RMX-02-PTW-0011 (Work at Height), ran out at 18:00 without closing → shown as Expired at 18:00, recorded by 18:15; the next morning the Supervisor closes it out → "Expired, closed out".

## Functional Requirements

The system shall:

1. Record closure requests with a label and notify `.control` holders.
2. Close only with closure readiness complete, from Active (suspended or not) or Expired.
3. Keep `expired_at` on close-out and show "Expired, closed out".
4. Make Closed permits read-only through routes and the trigger; lock comments.
5. Expire permits automatically (PLT-36 job) and send the notices once.
6. Count "Expired, not closed" in the register.

## Validation Rules

Notes ≤ 1,000; closure checks per the pinned version.

## Permission Rules

Request closure: requester, person in charge. Close: `.control`.

## Database Impact

`permit`: `closure_requested_at/by/note`, `closed_at/by`, `closing_note`, `expired_at`; `permit_check` (occasion `closure`). Trigger refusing content updates on Closed permits.

## API Requirements

- `POST /api/v1/projects/{projectId}/permits/{id}/transitions` `{ to: 'request_closure', note? }` · `{ to: 'close', version, checks, note? }`.

## UI Requirements

- "Expired, not closed" banner with a **Close out** button for `.control`; the status reads "Expired" in words with an icon.
- After closing, edit controls are gone (not disabled); the print view shows the closure block.

## Error Handling

| Case                                                         | Response                            |
| ------------------------------------------------------------ | ----------------------------------- |
| Closure checks incomplete or failing                         | `422 PERMIT_INCOMPLETE` (parts)     |
| Close from Draft / Pending / Approved / Cancelled / Rejected | `409 PERMIT_TRANSITION_NOT_ALLOWED` |
| Write on Closed                                              | `409 PERMIT_LOCKED`                 |
| Not `.control`                                               | `403 FORBIDDEN`                     |

## Notifications

`permit.closure_requested` (`.control`), `permit.closed` (requester, person in charge), `permit.expiring`, `permit.expired`.

## Audit Requirements

`permit.closure_requested`, `permit.closed` (checks, close-out yes/no), `permit.expired` (system).

## Acceptance Criteria

- Doc 12 §16 / Doc 21: a Closed permit can't be edited — route and SQL.
- Doc 21 "Expired permits become inactive automatically": at its end time a permit is no longer in force, before and after the job runs.
- An expired permit can be closed out and is reported as "Expired, closed out".
- An action can be raised from a Closed permit without changing it.

## Test Scenarios

- **Positive:** request closure; close from Active and from Suspended; close-out of Expired; expiry job and notices once; action from Closed.
- **Negative:** close without checks; close Approved (never activated) — refused (it expires or is cancelled); writes and comments on Closed (route and SQL); non-`.control`; read-only company.

## Future Improvements

Closure photos per check; area owner acceptance as a second signature; automatic closure request reminders at the end of the shift; archive with the project (O-53).
