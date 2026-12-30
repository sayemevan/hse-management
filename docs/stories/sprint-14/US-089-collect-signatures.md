# US-089 — Collect Digital Signatures

| Field    | Value                                                                                                            |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 09 — Toolbox Talk (Doc 24; numbered per O-233, Doc 24 "US-067")                                             |
| Priority | Must                                                                                                             |
| Status   | Approved                                                                                                         |
| Sources  | Product Book Doc 24 "Digital Signature", "Collect Signatures"; **Q-24**; D-09; T-119; O-241, O-242, O-245, O-246 |

## Business Goal

Each attendee confirms in their own hand that they were briefed — replacing the paper sign-in sheet — while the record stays honest about what it is: an image captured on a known device by a known user at a known time.

## User Story

As a **Supervisor**, I want each worker to sign on my phone after the talk, so that the register carries their signatures without a paper sheet.

## Description

### Methods (O-241, answers Q-24)

Per **Present** attendee, one of:

1. **Drawn signature** — the attendee signs on the conductor's (or any editor's) device in the signature pad (T-119). The name, employee ID and topic are shown above the pad in large text. Stored as PNG (≤ 600 × 240 px, ≤ 200 KB) in category `toolbox_talk_signature`, with `signed_at` (server time), `captured_by` (signed-in user) and a device label.
2. **Confirmed in the app** — an attendee with a user account (a project user, or the user linked to their workforce profile, D-09) opens **My toolbox talks › To confirm** and taps **"I attended and understood this talk"**. Notification `toolbox_talk.confirmation_requested` is sent when the talk starts or when they are marked Present on an In progress talk.
3. **Unable to sign** — recorded by an editor with a reason (5–200), e.g. "Hand injury — confirmed verbally".

Per talk, instead of per-attendee signatures: **Paper register** — a file of kind "Paper register" (US-088) uploaded by an editor satisfies the signature requirement for every Present attendee (O-243). The print view offers a **blank attendance sheet** for this (O-245).

### Rules (O-242)

- Signatures only while **In progress**.
- At most one **current** signature per attendee; **Clear** (editor) keeps the old one in history as cleared and allows a new capture.
- Marking a signed attendee Absent or removing them is refused (`409 TOOLBOX_TALK_SIGNED`).
- The **conductor signs last**, as "Conducted by", drawn or confirmed (they are signed in); this is part of closing (US-090).

### Signature collection mode

Full-screen flow from the register: **Collect signatures** → one Present, unsigned attendee at a time (in register order) → pad → **Save and next**, **Skip**, **Unable to sign**; progress "7 of 12"; ends on a summary listing unsigned people. Works in portrait and landscape; the pad is mirrored for nothing — strokes are recorded as drawn in both LTR and RTL layouts.

### What is not claimed

The page and the print view say "Signed on the device of {captured by} at {time}" under each image. It is **not** a qualified electronic signature; no certificate, hash chain or biometric data is stored.

## Actors

Editors (capture, unable to sign, clear, paper register), attendees with accounts (confirm), the conductor (signs as conductor).

## Preconditions

- Talk In progress; attendee Present.
- For confirmation in the app: the attendee has a user account.

## User Flow

1. 07:00 — Supervisor → **Collect signatures** → hands the phone to each worker in turn; 11 sign.
2. Worker 12 has a bandaged hand → **Unable to sign** "Hand injury — confirmed verbally".
3. The visiting client engineer, a user, confirms on his own phone from **To confirm**.
4. The Supervisor signs as conductor → readiness complete (US-090).

## Functional Requirements

The system shall:

1. Accept a drawn signature PNG per Present attendee on In progress talks, checking the file header, size and dimensions.
2. Record server time, capturing user and device label with every signature.
3. Let attendees with accounts confirm their own attendance, and only their own.
4. Record "unable to sign" with a reason.
5. Accept a paper register file as an alternative for the whole talk.
6. Keep cleared signatures in history.
7. Record the conductor's signature separately.

## Validation Rules

PNG only, ≤ 200 KB, ≤ 600 × 240 px, not blank (at least 1 % non-transparent pixels, checked on the page and the server); reason 5–200.

## Permission Rules

Capture, clear, unable to sign: editors. Confirm: the attendee themself (matched by user id or linked workforce profile), even without `.view`. Conductor signature: the conductor (or `.manage` on their behalf is **not** allowed — the conductor signs).

## Database Impact

`toolbox_talk_signature`: talk id, attendee id (null for conductor), role (`attendee` / `conductor`), method (`drawn` / `confirmed` / `unable`), file id, reason, signed at, captured by, device label, cleared at/by. Unique current signature per (talk, attendee) and one conductor signature per talk (partial unique index on `cleared_at IS NULL`).

## API Requirements

- `POST /api/v1/projects/{projectId}/toolbox-talks/{id}/signatures` (multipart: `attendeeId` or `role=conductor`, `method`, `image`, `reason`).
- `DELETE …/signatures/{signatureId}` (clear).
- `POST …/toolbox-talks/{id}/confirm` (the signed-in attendee).
- `GET …/signatures/{signatureId}/image` (readers).

## UI Requirements

- Shared signature pad (T-119): clear button, "Sign here" line, minimum 280 px wide on a 375 px phone, pointer and touch, no page scroll while drawing.
- Each row shows the method in words ("Signed", "Confirmed in app", "Unable to sign: …") with an icon.
- To confirm list on the home screen for users with pending confirmations.

## Error Handling

| Case                                      | Response                                  |
| ----------------------------------------- | ----------------------------------------- |
| Not a PNG, too large, too big or blank    | `422 SIGNATURE_INVALID`                   |
| Talk not In progress                      | `409 TOOLBOX_TALK_TRANSITION_NOT_ALLOWED` |
| Attendee not Present                      | `409 CONFLICT`                            |
| Already signed (current signature exists) | `409 TOOLBOX_TALK_SIGNED`                 |
| Confirming for someone else               | `403 FORBIDDEN`                           |

## Notifications

`toolbox_talk.confirmation_requested` (attendees with accounts, once per talk).

## Audit Requirements

`toolbox_talk.signature_captured` (method), `.signature_cleared`, `.attendance_confirmed`, `.conductor_signed`, `.paper_register_added`.

## Acceptance Criteria

- Q-24 (O-241): a drawn signature is stored as an image with server time, capturing user and device, and shown with that caption.
- An attendee can confirm only their own attendance.
- A cleared signature stays in history.
- A paper register satisfies the signature requirement for the whole talk.

## Test Scenarios

- **Positive:** drawn signature saved and served; confirmation by an attendee user and by a linked workforce user; unable to sign; clear and re-capture; paper register; conductor signature.
- **Negative:** JPEG or 300 KB or 1,200 × 600 image; blank PNG; signing on Draft or Completed; second current signature; confirming for another person; Absent attendee; read-only company.

## Future Improvements

Offline signature capture (O-247); signing the permit crew briefing (O-216 "Crew briefed") with the same pad; certificate-based e-signatures; PIN confirmation for attendees without accounts.
