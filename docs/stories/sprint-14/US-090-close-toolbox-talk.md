# US-090 — Close Toolbox Talk

| Field    | Value                                                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 09 — Toolbox Talk (Doc 24; numbered per O-233, Doc 24 "US-068")                                     |
| Priority | Must                                                                                                     |
| Status   | Approved                                                                                                 |
| Sources  | Product Book Doc 24 "Close Meeting", "History", rules 4 and 5; T-115, T-117; O-238, O-243 – O-245, O-248 |

## Business Goal

A closed talk is a permanent, trustworthy record for audits: complete, signed and unchangeable, with any later correction visible as an addendum rather than a silent edit.

## User Story

As a **Supervisor**, I want to close the toolbox talk once everyone has signed, so that the record is final and the crew can start work.

## Description

**Readiness** (`toolboxTalkReadiness`, T-117, O-243) — shown live as a checklist on the page; the server re-runs it:

| Part         | Rule                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------- |
| `topic`      | A topic title and at least one key point                                                    |
| `attendance` | At least one Present attendee; no attendee left Expected                                    |
| `signatures` | Every Present attendee signed, confirmed or "unable to sign" — or a paper register attached |
| `conductor`  | The conductor's signature                                                                   |

**Close** (In progress; conductor, creator, `.manage`) → **Completed** with `completed_at/by`. Everything becomes **read-only** (trigger): header, topic, attendance, notes, files, signatures, links. `toolbox_talk.completed` goes to the creator when they are not the conductor.

**Addenda** (O-244): `.manage` holders add a text addendum (5–1,000) to a Completed talk; shown under the talk with who and when; never edited or removed.

**History** (Doc 24 "History"): the talk's history tab lists every change from creation to completion and the addenda; the register keeps Completed and Cancelled talks for ever (rule 5); the project timeline shows "Toolbox talk RMX-02-TBT-0031 completed — 13 present".

**Print** (O-245): the print view shows header, topic and key points, assessments briefed, notes and questions, the attendance register with signature images and methods, the conductor's signature, addenda. Uses the print stylesheet (controls hidden).

**Cancel** a talk that did not take place: PLT-37.

## Actors

Conductors, creators, `.manage` holders.

## Preconditions

- Talk In progress; readiness empty.

## User Flow

1. 07:05 — the readiness panel shows all four parts ticked → **Close talk** → confirm "The talk becomes read-only" → Completed.
2. The next day the HSE Manager notices a misspelt name → **Add addendum** "Attendee 14: Mohammed Al-Harbi (not Al-Harby)".
3. An auditor opens the talk two months later, prints it.

## Functional Requirements

The system shall:

1. Compute readiness identically on the page and the server.
2. Complete only In progress talks with empty readiness.
3. Make Completed talks read-only through routes and the trigger.
4. Let `.manage` holders append addenda to Completed talks.
5. Keep the full history and never delete talks.
6. Print the talk with signatures.

## Validation Rules

Addendum 5–1,000.

## Permission Rules

Close: conductor, creator, `.manage`. Addendum: `.manage`. Print and history: readers.

## Database Impact

`toolbox_talk`: `completed_at`, `completed_by`, `addenda` (JSON append-only). Trigger refusing content updates on Completed rows except appending to `addenda`, and `DELETE` on `toolbox_talk`, `toolbox_talk_attendee`, `toolbox_talk_signature` of a Completed talk.

## API Requirements

- `POST /api/v1/projects/{projectId}/toolbox-talks/{id}/transitions` `{ to: 'complete', version }`.
- `POST …/toolbox-talks/{id}/addenda` `{ text }`.
- `GET …/toolbox-talks/{id}/history`.

## UI Requirements

- Readiness panel with each part in words and a link to fix it ("2 people have not signed — Collect signatures").
- After completion the edit controls are gone (not disabled); the status reads "Completed" with an icon.
- Print button on every talk; "Blank attendance sheet" on Drafts.

## Error Handling

| Case                       | Response                                  |
| -------------------------- | ----------------------------------------- |
| Readiness parts missing    | `422 TOOLBOX_TALK_INCOMPLETE` (parts)     |
| Not In progress            | `409 TOOLBOX_TALK_TRANSITION_NOT_ALLOWED` |
| Write on Completed         | `409 TOOLBOX_TALK_LOCKED`                 |
| Addendum without `.manage` | `403 FORBIDDEN`                           |

## Notifications

`toolbox_talk.completed` (creator, if not the conductor).

## Audit Requirements

`toolbox_talk.completed` (present, absent, signature methods counts), `toolbox_talk.addendum_added`.

## Acceptance Criteria

- Doc 24 rule 4: after completion every write is refused — route and SQL.
- Doc 24 rule 5: history kept; talks and their attendance never deleted.
- Doc 24 rule 2: completion refused with no Present attendee.
- An addendum appears with who and when and the original stays unchanged.

## Test Scenarios

- **Positive:** complete with drawn signatures; with a paper register; with "unable to sign"; addendum; print view; history list.
- **Negative:** complete with an Expected row; without the conductor's signature; with an unsigned Present attendee; on Draft; edit after Completed (route and SQL); addendum by a conductor without `.manage`; read-only company.

## Future Improvements

Reopen with approval; a one-page A4 print layout; automatic sharing of the completed talk to the project's daily report (Doc 30).
