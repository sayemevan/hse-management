# US-087 — Record Attendance

| Field    | Value                                                                                                                         |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 09 — Toolbox Talk (Doc 24; numbered per O-233, Doc 24 "US-065")                                                          |
| Priority | Must                                                                                                                          |
| Status   | Approved                                                                                                                      |
| Sources  | Product Book Doc 24 "Attendance Register", rules 2 and 3; Doc 09 (workforce); D-09; O-78; `WorkforceDirectory`; O-237 – O-239 |

## Business Goal

The register shows exactly who was briefed and who was expected but missed it, built from the project's workforce in seconds rather than typed name by name.

## User Story

As a **Foreman**, I want to load my project crew into the attendance register and tick who is present, so that the record shows who attended today's talk and who did not.

## Description

**Adding attendees** (Draft and In progress; editors):

- **Load project crew** (O-237): adds every workforce member **assigned to the project on the talk's date**, optionally filtered by **employer** and **job position**, as **Expected**. Members already on the register are skipped.
- **Search**: company workforce by name, employee ID or employer (`WorkforceDirectory`), added as Present.
- **Project user**: a project member without a workforce profile, added by name.
- **Visitor**: name (3–120) and company (0–120), added as Present.

Each attendee row: name (and Arabic name when recorded), employee ID, employer, job position, **attendance** — **Expected**, **Present** or **Absent** — an optional **arrived late** flag and note (0–200) (O-239), and **warnings** (never blocks): "Not assigned to this project on 2026-12-30", "Status: Suspended", "Medical record expired".

**Marking**: large Present / Absent buttons per row; **Mark all present**; a counter "12 present · 1 absent · 2 expected". An attendee can be removed while Draft or In progress unless they have signed (`409 TOOLBOX_TALK_SIGNED`). Marking a signed attendee Absent is refused likewise (O-242).

**Limits**: 1–200 attendees per talk (`409 TOOLBOX_TALK_ATTENDEE_LIMIT`). The **conductor** is not an attendee row; they are shown at the top and sign as conductor (US-089).

**At close** (O-238, O-243): at least one Present attendee, and no Expected rows left.

## Actors

Conductors, creators and `.manage` holders (editors).

## Preconditions

- Talk in Draft or In progress; the caller is an editor (T-120).
- Workforce assignments exist for "Load project crew" (Sprint 7); otherwise search or visitors.

## User Flow

1. Foreman opens RMX-02-TBT-0031 → **Load project crew** → employer "Al-Bina Steel" → 14 people added as Expected.
2. Taps Present for 12, Absent for 1 (on leave), and one stays Expected → **Mark remaining…** prompts Present / Absent.
3. Adds a visitor "Eng. Faisal Al-Qahtani, Client" as Present.
4. A warning shows on one row: "Medical record expired" — the Foreman informs the Safety Officer.

## Functional Requirements

The system shall:

1. Add project crew by assignment on the talk's date, with optional filters, skipping duplicates.
2. Add attendees by workforce search, project user or visitor name.
3. Record Expected, Present or Absent, arrived late and a note per attendee.
4. Show availability warnings without blocking.
5. Refuse removing or marking Absent an attendee who has signed.
6. Enforce 200 attendees per talk.

## Validation Rules

Visitor name 3–120, company ≤ 120; note ≤ 200; one row per workforce member and per user per talk (unique index).

## Permission Rules

Editors only (conductor, creator, `.manage`); readers see the register; Workers who attended see the full register of a Completed talk (it is a public site record).

## Database Impact

`toolbox_talk_attendee`: talk id, kind (`workforce` / `user` / `visitor`), workforce member id, user id, name, alt name, company, employer and job position at the time (copied for the record), attendance, arrived late, note, position, added by/at. Unique (`talk_id`, `workforce_member_id`) and (`talk_id`, `user_id`).

## API Requirements

- `POST /api/v1/projects/{projectId}/toolbox-talks/{id}/attendees` `{ loadCrew: { employer?, jobPositionId? } }` | `{ workforceMemberId }` | `{ userId }` | `{ visitor: { name, company? } }`.
- `PATCH …/attendees/{attendeeId}` `{ attendance?, arrivedLate?, note? }`; `PATCH …/attendees` `{ markAll: 'present' }`.
- `DELETE …/attendees/{attendeeId}`.

## UI Requirements

- Register as cards on a phone, one person per row with Present / Absent toggle buttons at least 44 px tall; status in words ("Present") not colour alone.
- Employee IDs and dates in `<bdi dir="ltr">`; Arabic names shown when the UI is Arabic.
- Counter sticky at the top of the register.

## Error Handling

| Case                                  | Response                          |
| ------------------------------------- | --------------------------------- |
| 201st attendee                        | `409 TOOLBOX_TALK_ATTENDEE_LIMIT` |
| Duplicate member or user              | `409 CONFLICT`                    |
| Remove or mark Absent a signed person | `409 TOOLBOX_TALK_SIGNED`         |
| Talk Completed or Cancelled           | `409 TOOLBOX_TALK_LOCKED`         |

## Notifications

None.

## Audit Requirements

`toolbox_talk.attendees_loaded` (count), `toolbox_talk.attendee_added`, `.attendee_updated`, `.attendee_removed`.

## Acceptance Criteria

- Doc 24 rule 3: every attendee has a recorded attendance; a talk can't be completed with Expected rows.
- Doc 24 rule 2: a talk can't be completed without at least one Present attendee.
- "Load project crew" adds only members assigned on the talk's date.
- Warnings never stop a member from being added.

## Test Scenarios

- **Positive:** load crew with and without filters; duplicates skipped; search add; visitor add; mark all present; arrived late; warnings returned.
- **Negative:** 201st attendee; duplicate member; remove a signed attendee; mark a signed attendee Absent; edit on Completed; non-editor; read-only company.

## Future Improvements

Badge or QR scan to mark attendance; attendance from the day's permit crews; per-person arrival times.
