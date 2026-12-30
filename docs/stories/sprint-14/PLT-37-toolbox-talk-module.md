# PLT-37 — Toolbox Talk Module: Model, Workflow, Numbering, Visibility, Register, Risk Assessment Links, Actions

| Field    | Value                                                                                                                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 24 — Epic 09: Toolbox Talk; numbered per O-233)                                                                                                                         |
| Priority | Must                                                                                                                                                                                          |
| Status   | Approved                                                                                                                                                                                      |
| Sources  | Product Book Doc 24 (all); Doc 23 briefing; Master Rules "Module Independence", "Master Data"; review §4 rec. 4, 5; T-35, T-57, T-60, T-78, T-100, T-111, T-112; T-114 – T-121; O-233 – O-248 |

## Business Goal

One place where every daily safety briefing of a project is recorded and can be found again: what was discussed, who was there, who signed and what was raised — so that an auditor can trace "the first safety checkpoint of the working day" for any date (Doc 24 "Final Principle").

## User Story

As an **HSE Manager**, I want every toolbox talk of a project recorded with a number, a status and its attendance, so that I can see which crews were briefed today and prove it later.

## Description

### Records

A **toolbox talk** belongs to one project (Doc 24 rule 1), has a number (T-116), a status (T-115), a date and start time, a conductor, a topic copied from the library or written freely (T-117), attendance (US-087), notes and files (US-088), signatures (US-089) and optional links to approved risk assessments (T-118).

### Workflow (T-115)

| Transition | From               | To          | Actor                                     | Guards                                                                                                      |
| ---------- | ------------------ | ----------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `create`   | —                  | Draft       | `.conduct`                                | Project accepts records or is On Hold (O-181); date within ±7 days (O-236)                                  |
| `start`    | Draft              | In progress | conductor, creator, `.manage`             | A topic chosen; date is today in the company time zone, or earlier (recording a talk held offline on paper) |
| `complete` | In progress        | Completed   | conductor, creator, `.manage`             | `toolboxTalkReadiness` empty (O-243)                                                                        |
| `cancel`   | Draft, In progress | (flag)      | conductor, creator (own Draft), `.manage` | Reason 5–500; no signature captured yet, unless `.manage`                                                   |

Completed is **final and read-only** (Doc 24 rule 4, T-117 trigger). Cancelled talks keep their number and stay in history with the reason. Every change is a conditional update on (`status`, `version`).

Labels: "Planned for 06:45" (Draft, today or later), "Awaiting signatures (3)" (In progress with present attendees not yet signed), "Paper register attached".

### Numbering (T-116)

`{project code}-TBT-{0001}`, one counter per project, given at creation, never reused.

### Visibility (T-120)

- **Completed** and **In progress** talks: every holder of `projects.toolbox_talks.view`.
- **Draft** and **Cancelled** talks: the conductor, the creator and `.manage` holders.
- A signed-in **attendee** (user account, or the user linked to an attendee's workforce profile, D-09) sees the talk they are on and can confirm it (US-089), without `.view`.

### Register and My toolbox talks

Project tab **Toolbox talks**: **Today** first, then by date descending. Counts: **Today**, **In progress**, **Awaiting signatures**, **Completed this week**, **Cancelled** (hidden by default). Filters: date range, topic, category, place, conductor, status, mine. Cards: number, topic title (in the user's language, falling back to the other), date and time in `<bdi dir="ltr">`, place, conductor, attendance "12 present · 1 absent", status in words with an icon.

**My toolbox talks** (`/me/toolbox-talks`): **To confirm** (talks where I am a Present attendee without a signature), **Attended** (last 90 days), **Conducted**.

### Risk assessment links (T-118)

0–3 links to approved, usable revisions of the same project, through `RiskAssessmentDirectory.listApprovedForProject` and `isUsable` at link time only. The talk page shows each link's number, revision, title and highest residual band. The module registers `registerRiskAssessmentUsage({ module: 'toolbox_talk' })` with no supersede or retire reaction.

### Actions (T-121)

A holder of `projects.actions.create` can raise an action from an **In progress** or **Completed** talk; source `{ module: 'toolbox_talk', recordId }`, `describe` → "RMX-02-TBT-0031 · Heat stress and hydration", `canView` through `toolboxTalkAccess`. The talk is not changed.

### Places

Talks register with `PlaceUsage` (T-39): an Area, Location or Work Zone used by a talk can't be deleted.

### History and timeline

Every write appends to the talk's history (who, when, what) and the project timeline (`ACTIVITY_ACTIONS`: `toolbox_talk.created`, `.started`, `.completed`, `.cancelled`, `.addendum_added`).

## Actors

Conductors (Supervisors, Foremen, Site Engineers, Safety Officers), managers (`.manage`), attendees, auditors and clients (readers).

## Preconditions

- The company has projects with workforce assigned (Sprint 7).
- Topics seeded or created (US-086).

## User Flow

1. 06:30 — the Supervisor opens **Toolbox talks** on RMX-02 → **New** → "Heat stress and hydration" → RMX-02-TBT-0031 (Draft).
2. 06:45 — **Start talk** → In progress; attendance, notes, signatures (US-087 – US-089).
3. 07:05 — **Close** → Completed, read-only.
4. The HSE Manager filters **Today** and sees four talks completed and one in progress.

## Functional Requirements

The system shall:

1. Keep every talk in one project, numbered per project, never deleted.
2. Enforce `TOOLBOX_TALK_WORKFLOW` with conditional updates.
3. Make Completed talks read-only through routes and a trigger.
4. Restrict Draft and Cancelled talks to the T-120 audience in the register, the page, files, actions and notifications.
5. Link only usable approved risk assessment revisions of the same project.
6. Let actions be raised from In progress and Completed talks without changing them.
7. Record history and timeline entries for every write.

## Validation Rules

See O-236 and the stories. Cancel reason 5–500. Search 0–100 characters.

## Permission Rules

`projects.toolbox_talks.view`, `.conduct`, `.manage` (O-248); `projects.actions.create` for actions. Company-wide roles act in every project (O-45). Archived and Closed projects are read-only (O-53).

## Database Impact

Tables `toolbox_talk`, `toolbox_talk_attendee`, `toolbox_talk_signature`, `toolbox_talk_risk_assessment`, `toolbox_talk_file`, `toolbox_talk_topic` (T-114). Counter kind `toolbox_talk`. Triggers: no `DELETE` on `toolbox_talk`; no content update on a Completed talk except `addenda` (append-only, checked in the trigger by length growth) and `updated_at`. Indexes: (`project_id`, `talk_date`), (`project_id`, `status`), (`conductor_user_id`).

## API Requirements

- `GET /api/v1/projects/{projectId}/toolbox-talks?filter=&date=&topic=&category=&place=&conductor=&mine=&all=&search=&offset=&limit=`
- `…/toolbox-talks?attendee={memberId}` for the workforce profile's "Toolbox talks attended" section (O-240)
- `GET /api/v1/me/toolbox-talks?tab=to_confirm|attended|conducted`
- `POST /api/v1/projects/{projectId}/toolbox-talks/{id}/transitions` `{ to, version, reason? }`
- `POST …/toolbox-talks/{id}/actions` (Sprint 8 action body)
- `GET …/toolbox-talks/{id}/history`

## UI Requirements

- Project tab **Toolbox talks** with Today first and counts as chips.
- Status always in words with an icon; dates and numbers in `<bdi dir="ltr">`.
- Home link **My toolbox talks** with the To confirm count.

## Error Handling

| Case                                    | Response                                  |
| --------------------------------------- | ----------------------------------------- |
| Transition not allowed from the status  | `409 TOOLBOX_TALK_TRANSITION_NOT_ALLOWED` |
| Write on a Completed or Cancelled talk  | `409 TOOLBOX_TALK_LOCKED`                 |
| Stale `version`                         | `409 CONFLICT`                            |
| Not the conductor, creator or `.manage` | `403 TOOLBOX_TALK_NOT_EDITOR`             |
| Draft of someone else without `.manage` | `404 NOT_FOUND`                           |
| Project Closed or Archived              | `409 PROJECT_NOT_ACCEPTING_RECORDS`       |

## Notifications

`toolbox_talk.confirmation_requested`, `toolbox_talk.completed` (US-089, US-090). Recipients must be able to view (T-41).

## Audit Requirements

`toolbox_talk.created`, `.updated`, `.started`, `.completed`, `.cancelled`, `.addendum_added`, `.risk_assessments_changed`, `.action_raised`.

## Acceptance Criteria

- Doc 24 rule 1: a talk belongs to exactly one project; moving it is impossible.
- Doc 24 rule 4: a Completed talk can't be edited — route and SQL.
- Doc 24 rule 5: talks are never deleted — route and SQL; cancelled talks stay in history.
- A Worker sees In progress and Completed talks of their project, never someone else's Draft.
- An action raised from a Completed talk gets the next action number and is listed on the talk.

## Test Scenarios

- **Positive:** create, start, complete; cancel a Draft; register filters and counts; My toolbox talks tabs; action from a Completed talk; history entries.
- **Negative:** complete with readiness parts missing; write on Completed (route and SQL); delete (SQL); start a talk dated tomorrow; Draft hidden from a Worker; read-only company.

## Future Improvements

Offline capture (O-247); recurring talk schedules ("every working day at 06:45"); attendance counting as training (O-240); dashboard of briefing coverage per crew (Doc 30).
