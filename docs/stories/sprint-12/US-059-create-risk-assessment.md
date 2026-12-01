# US-059 — Create Risk Assessment

| Field    | Value                                                                                                                                        |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 09 — Risk Assessment (Doc 14; Doc 23 "Epic 08", O-183)                                                                                  |
| Priority | Must                                                                                                                                         |
| Status   | Approved                                                                                                                                     |
| Sources  | Product Book Doc 23 "Create Risk Assessment", "JSA", "JHA", business rules; T-94, T-95, T-98; O-186–O-188, O-194, O-195, O-197, O-198, O-201 |

## Business Goal

Start an assessment for a specific piece of work in a minute — or from one already approved for similar work — so that preparing it before work starts is the easy path (Doc 23 "identify hazards before work starts").

## User Story

As a **Site Engineer**, I want to create a JSA for tomorrow's steel lifting on my project, name the team that prepared it and attach the lift plan, so that hazards and controls can be recorded and approved before the work begins.

## Description

**New assessment** (needs `projects.risk_assessments.prepare` on the project; the project accepts records or is On Hold, O-197). The sheet asks:

- **Kind**: Job Safety Analysis (JSA), Job Hazard Analysis (JHA), General risk assessment (O-187), with a one-line explanation of each.
- **Title** (5–120), **scope of work** (10–4,000).
- Optional: **place** (Area → Location → Work Zone pickers, O-56), **planned work start / end dates**, **references** (500).

**Create** gives the number (`RMX-02-RA-0003`, T-98), **Rev 0**, status **Draft**, owner = the creator, and **pins the current risk matrix version** (O-195). The page opens on the worksheet (US-060).

**Copy from approved** (O-194): the sheet's second tab lists Approved and Superseded assessments of the company's projects the user can view (search by number or title, filter by kind and project). Copying creates a new Draft Rev 0 with a new number in the **current** project, with kind, title (editable before create), scope, references, steps, hazards and controls copied; ratings are kept when the matrix size matches, else cleared. Place, dates, team, files, owner and actions are not copied. History records "Copied from RMX-01-RA-0012 Rev 2".

**Team** (US-059 owns it): up to 15 members; each is a **project user** (any user who can view the project), a **workforce member** (from `WorkforceDirectory`, assigned to the project) or a **name with a company**, plus a role text (up to 80). Team **users** who hold `.prepare` can edit the draft and submit it; every team member is excluded from approving it (O-192). Users added are notified (`risk_assessment.team_added`).

**Attachments** (O-198): PDF, JPEG, PNG or WebP, 10 MB each, 20 per revision, with an optional caption (200). Editors add and remove them while Draft.

**Owner transfer**: `.manage` can transfer ownership of an open revision to another `.prepare` holder on the project (reason, audited, new owner notified through `team_added`).

**Header edits**: editors change title, kind, scope, place, dates and references while Draft, with the revision's `version`.

## Actors

Preparers (Site Engineer, Supervisor, Foreman, Safety Officer, Project Manager, HSE roles); managers (transfer).

## Preconditions

- Caller holds `.prepare` on the project; the project accepts records or is On Hold.
- For a copy, the source revision is Approved or Superseded and the caller can view its project.

## User Flow

1. Project → Risk assessments → **New**.
2. Kind **JSA**, title "Steel beam lifting — Building A level 3", scope, Area "Building A", start 2 Dec.
3. **Create** → RMX-02-RA-0003 Rev 0 (Draft).
4. Team → add فاطمة الزهراني (Supervisor, user) and "Ahmed Saleh — ABC Cranes" (name, role "Crane operator").
5. Attachments → `lift-plan.pdf`.

## Functional Requirements

The system shall:

1. Create the revision, its number (T-60) and series id in one batch, pinning the current matrix version.
2. Copy content from an approved or superseded revision as O-194, re-rating or clearing ratings per O-195, and record the source.
3. Keep `project_id` fixed after creation.
4. Store the team with exactly one of user / workforce member / name per row; refuse a user who can't view the project or a workforce member not assigned to it.
5. Store attachments through the file service with the category limits; count storage against the plan (D-28).
6. Refuse header, team and file writes on revisions that aren't Draft (`RISK_ASSESSMENT_LOCKED`), and by non-editors (`RISK_ASSESSMENT_NOT_EDITOR`).

## Validation Rules

Title 5–120; scope 10–4,000; references ≤ 500; end date ≥ start date; team ≤ 15, role text ≤ 80, names 2–120, company ≤ 120; files per O-198; place must belong to the project and be active.

## Permission Rules

Create and copy: `.prepare`. Edit: owner, team users holding `.prepare`, `.manage`. Transfer: `.manage`.

## Database Impact

`risk_assessment` (header columns, `series_id`, `copied_from_id`, `matrix_version`), `risk_assessment_member`, `risk_assessment_file`; counter kind `risk_assessment`.

## API Requirements

- `POST /api/v1/projects/{projectId}/risk-assessments` `{ kind, title, scope, placeId?, workStartOn?, workEndOn?, references? }` or `{ copyFrom: revisionId, title? }` → `201` with the revision.
- `GET`, `PATCH /api/v1/projects/{projectId}/risk-assessments/{id}` (`version`).
- `PUT …/risk-assessments/{id}/team` `{ version, members: [...] }`.
- `POST …/files`, `DELETE …/files/{fileId}`, `GET …/files/{fileId}`.
- `PATCH …/risk-assessments/{id}/owner` `{ ownerId, reason }`.

## UI Requirements

- The New sheet is full-screen on phone; kind as three large choices with explanations.
- Copy list shows number, revision, title, project, kind and highest residual band.
- Team members as cards with a "User", "Workforce" or "Name" tag (not colour alone).

## Error Handling

| Case                                     | Response                                 |
| ---------------------------------------- | ---------------------------------------- |
| Project closed or archived               | `409 PROJECT_NOT_ACCEPTING_RECORDS`      |
| Copy source not approved / not visible   | `404`                                    |
| Not an editor                            | `403 RISK_ASSESSMENT_NOT_EDITOR`         |
| Not Draft                                | `409 RISK_ASSESSMENT_LOCKED`             |
| Stale version                            | `409 CONFLICT`                           |
| 21st file / file too large or wrong type | `409 RISK_ASSESSMENT_FILE_LIMIT` / `422` |
| 16th team member                         | `422 RISK_ASSESSMENT_LIMIT`              |

## Notifications

`risk_assessment.team_added`.

## Audit Requirements

`risk_assessment.created` (kind, number, copied from), `.updated` (changed fields), `.team_changed`, `.file_added`, `.file_removed`, `.owner_transferred`.

## Acceptance Criteria

- A Site Engineer creates RMX-02-RA-0003 Rev 0 as a Draft; a Worker on the project doesn't see it.
- Copying an approved assessment from another project creates a new number in the current project with the same steps, hazards and controls and none of the team or files.
- A Client can't create one; an Auditor can't either.
- On an archived project creation is refused.

## Test Scenarios

- **Positive:** create each kind; copy with same-size and different-size matrix; team of users, workforce members and names; attachments; owner transfer; header edit.
- **Negative:** no permission; closed project; copy of a Draft; user not on the project in the team; limits; edit by a non-editor; edit after submit; stale version; read-only company.

## Future Improvements

Company template library by trade; copying from another company's shared library; importing an existing spreadsheet JSA.
