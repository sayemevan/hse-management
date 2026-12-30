# US-107 — Emergency Response Plan

| Field    | Value                                                                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 13 — Emergency Management (Doc 28, story added per O-285)                                                                                             |
| Priority | Must                                                                                                                                                       |
| Status   | Approved                                                                                                                                                   |
| Sources  | Doc 28 "Emergency Response Plan", "Create Emergency Plan", rules 1, 4; Doc 07 §10; Doc 08 §11; T-95, T-97, T-147, T-149; O-192, O-297, O-298, O-301, O-303 |

## Business Goal

Every project has one approved plan that people can read on their phone, and the company can show which plan was in force on any day.

## User Story

As a **Safety Officer**, I want to write the project's emergency plan and have it approved, so that everyone follows the same steps.

## Description

### Content (O-297)

| Part             | Rule                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------- |
| Scope            | Optional, 2,000                                                                          |
| Alarm            | Required, 5–1,000: how it sounds, who raises it, how to report                           |
| Assembly points  | 1–10: name (2–80), directions (optional, 300), place (optional), map position (optional) |
| Nearest hospital | Required: name (2–120), address or directions (5–300), phone (optional)                  |
| Scenarios        | 1–15: title (3–80), kind, 1–20 steps of 3–500 characters with "who" (optional, 80)       |
| Drill intervals  | Fire and Evacuation: 1–24 months, default 6 (O-301)                                      |
| Files            | Up to 10: site layout, escape routes, documents                                          |

The text is written in **one language per plan** (English or Arabic, chosen at the top, which sets its direction). A company with both groups on site can attach a translation as a file.

**Scenario outlines**, added with one tap and then edited: Fire, Evacuation, Medical emergency, Spill or release, Collapse or trapped person, Rescue from height, Severe weather, Electric shock. Each brings a title and 4–6 general steps in the plan's language. The texts are drafted during the build and listed for PO review before acceptance. The plan can't be submitted while an outline is unchanged and unconfirmed ("I checked these steps for this site").

### Revisions and approval (T-147, O-298)

| Transition | From      | To        | Actor                     | Guards                                                 |
| ---------- | --------- | --------- | ------------------------- | ------------------------------------------------------ |
| `create`   | —         | Draft     | `.manage`                 | No open revision; Rev 1 and later start as a copy      |
| `submit`   | Draft     | Submitted | `.manage`                 | Complete; Rev 1 and later need a change note (5–1,000) |
| `return`   | Submitted | Draft     | `.approve`                | Reason 5–1,000                                         |
| `withdraw` | Submitted | Draft     | the submitter, `.manage`  | —                                                      |
| `approve`  | Submitted | Approved  | `.approve`, not an author | Review date 1–24 months ahead, default 12              |
| `discard`  | Draft     | (deleted) | `.manage`                 | Only a draft that was never submitted                  |

Approving makes the earlier approved revision **Superseded** in the same batch. "Author" is the creator, the submitter and everyone who edited this revision. A company-wide role may approve their own only when nobody else on the project can (O-192).

A plan past its review date stays in force and shows "Review overdue". **Confirm without changes** (`.approve`, not an author of the revision) sets a new review date with a note; it is recorded in history and doesn't create a revision.

### Reading

Everyone with `.view` reads the approved revision: assembly points first, then scenarios as a list that opens one at a time, with large numbered steps. Superseded revisions are under **Earlier revisions**, with the dates they were in force.

## Actors

`.manage` holders (write), `.approve` holders, everyone on the project (read).

## Preconditions

- The project accepts records or is On Hold.

## User Flow

1. The Safety Officer: **Emergency → Create plan** → adds Fire, Evacuation and Medical outlines, adapts them, marks two assembly points, attaches the layout → **Submit**.
2. The Project Manager reads it → **Return** "Gate 3 is closed until March" → corrected → **Approve**, review in 12 months.
3. Everyone gets "New emergency plan for RMX-02". Next year: **Revise** → Rev 1.

## Functional Requirements

The system shall:

1. Keep one open and one approved revision per project.
2. Check completeness with one shared function on the page and the server.
3. Refuse approval by an author, except the recorded O-192 case.
4. Supersede and approve in one batch.
5. Refuse changes to submitted (except return), approved and superseded content.
6. Put the approved revision into the offline pack.
7. Answer which revision was in force at a given time.

## Validation Rules

As the tables. The content is saved whole with its `version`; a stale save is refused.

## Permission Rules

`projects.emergency.manage`, `.approve`, `.view`. Drafts and submitted revisions: `.manage` and `.approve` only.

## Database Impact

`emergency_plan`: `revision`, `status`, `language`, `content` (JSON), `change_note`, `review_on`, `fire_interval_months`, `evacuation_interval_months`, submitted, returned, approved, superseded columns, `editor_ids` (JSON), `self_approved`, `version`. Unique (`project_id`, `revision`) and one open revision per project. Triggers per T-150. Files in `emergency_file`; a new revision links the same files.

## API Requirements

- `GET /api/v1/projects/{projectId}/emergency/plan` (approved, and the open one if allowed), `POST …/plan`, `GET`, `PUT …/plan/{revisionId}`, `DELETE …/plan/{revisionId}` (discard), `POST …/plan/{revisionId}/transitions`, `POST …/plan/{revisionId}/confirm`.

## UI Requirements

- The editor saves on request and warns about unsaved changes; missing parts are listed with links.
- Steps can be moved with buttons. A printed plan starts with the contacts and assembly points.
- "Review overdue" is in words with an icon. A map position opens the phone's map app; with no signal the directions text remains.

## Error Handling

| Case                                 | Response                                    |
| ------------------------------------ | ------------------------------------------- |
| A second open revision               | `409 EMERGENCY_PLAN_OPEN`                   |
| Submit or approve with parts missing | `422 EMERGENCY_PLAN_INCOMPLETE` (the parts) |
| Change of a locked revision          | `409 EMERGENCY_PLAN_LOCKED`                 |
| Author approves                      | `403 EMERGENCY_SELF_APPROVAL`               |
| Stale save                           | `409 CONFLICT`                              |

## Notifications

`emergency.plan_submitted` (`.approve` holders except authors), `emergency.plan_returned` (authors), `emergency.plan_approved` (every project user with `.view`). Review reminders in PLT-42.

## Audit Requirements

`emergency_plan.created`, `.updated`, `.submitted`, `.returned`, `.withdrawn`, `.approved`, `.superseded`, `.confirmed`, `.discarded`.

## Acceptance Criteria

- Nobody can approve a plan they edited, except in the recorded O-192 case.
- Doc 28 rule 4: an approved revision can't be changed or deleted, by route or in SQL.
- After an approval, a phone that was online once shows the new plan with the server stopped.
- An unconfirmed outline stops the submit.

## Test Scenarios

- **Positive:** Rev 0 to Rev 1; return and withdraw; confirm without changes; two outlines; an Arabic plan; in-force lookup.
- **Negative:** editor who isn't the creator approves; two open revisions; empty scenario; Worker reads a draft; update in SQL; stale save.

## Future Improvements

Both languages side by side; company plan templates; plan in PDF (Sprint 18); a "read and understood" confirmation.
