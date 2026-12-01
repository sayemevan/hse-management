# PLT-35 — Risk Assessment Module: Model, Workflow, Revisions, Numbering, Visibility, Register, Jobs

| Field    | Value                                                                                                                                                                                                                            |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 14 Epic 09 — Risk Assessment; Doc 23 "Epic 08", O-183)                                                                                                                                                     |
| Priority | Must                                                                                                                                                                                                                             |
| Status   | Approved                                                                                                                                                                                                                         |
| Sources  | Product Book Doc 23, Doc 12 §9, Doc 07 §10; Master Rules "Module Independence", "Master Data"; review §4 rec. 2, 4, 5; T-57, T-60, T-63, T-64, T-78, T-79, T-87, T-93; T-94–T-102; O-183–O-186, O-193, O-196, O-197, O-199–O-205 |

## Business Goal

One place where every risk assessment of a project lives, with a status everyone reads the same way, a number that survives revisions, and a clear answer to "which version is in force?" — the answer permits will rely on in Sprint 13 (Doc 12 §9).

## User Story

As a **Safety Officer**, I want every JSA, JHA and risk assessment of my project in one register with its status, revision and review date, so that I know which ones are approved and in force and which need attention.

## Description

### Records

| Record   | Holds                                                                                                                                                                                                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Revision | One `risk_assessment` row: project, `series_id`, number, revision, kind, title, scope, references, place, work dates, owner, status, cancelled / retired flags, pinned matrix version, highest initial and residual band, workflow columns, review date, change note, `version` |
| Team     | Up to 15 members: a project user, a workforce member or a name with a company; a role text (US-059)                                                                                                                                                                             |
| Step     | Ordered job steps / activities (US-060)                                                                                                                                                                                                                                         |
| Hazard   | Type, description, persons at risk, initial and residual rating snapshots (US-060–US-062)                                                                                                                                                                                       |
| Control  | Hierarchy level, description, Existing / Additional, responsible, by when, link to the same control in the previous revision (US-062)                                                                                                                                           |
| File     | Attachment links (US-059)                                                                                                                                                                                                                                                       |

### Workflow (T-96, O-184)

`RISK_ASSESSMENT_WORKFLOW` in `packages/shared`:

| From                | Transition         | To                   | Who                                              | Guards                                                                                                     |
| ------------------- | ------------------ | -------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Draft               | submit             | Submitted            | owner or team user holding `.prepare`; `.manage` | readiness complete (T-97); change note for Rev ≥ 1; project accepts records or On Hold (O-197)             |
| Submitted           | withdraw           | Draft                | the submitter, `.manage`                         | no approver has opened it (`review_started_at` null)                                                       |
| Submitted           | return             | Draft                | `.approve`, not owner / team / submitter         | reason 5–1,000                                                                                             |
| Submitted           | approve            | Approved             | `.approve`, not owner / team / submitter (O-192) | readiness re-checked; no residual Critical; approval note if highest residual is High; review date (O-193) |
| Approved (previous) | (system) supersede | Superseded           | the approval of the next revision                | same batch as that approval                                                                                |
| Draft, Submitted    | cancel             | — (flag `cancelled`) | owner (Draft only), `.manage`                    | reason 5–1,000                                                                                             |
| Approved            | retire             | — (flag `retired`)   | `.manage`                                        | reason 5–500; no open revision of the series                                                               |

"Under review" is a label set by `POST …/review-start` (an approver opened the Approve sheet). Every transition is a conditional update on (`status`, `version`); a lost race returns `409 RISK_ASSESSMENT_TRANSITION_NOT_ALLOWED`.

**Revise** is not a transition of the revision: it creates a new Draft revision of the series (US-063). It needs the current revision to be Approved and not Retired, and no open revision in the series.

### Numbering (T-98)

`{project code}-RA-{0001}` from the T-60 counter, kind `risk_assessment`, taken in the create batch (copies too). Revisions keep the number: `RMX-02-RA-0003 Rev 1` (O-186). Cancelled assessments keep their numbers.

### Visibility (T-101, O-205)

| Audience | Who                                            | Sees                                                                                |
| -------- | ---------------------------------------------- | ----------------------------------------------------------------------------------- |
| Reader   | `projects.risk_assessments.view`               | Approved, Superseded and Retired revisions (everything on them, history included)   |
| Editor   | owner; team users while on the team; `.manage` | Their Draft and Submitted revisions; edit Drafts                                    |
| Preparer | `.prepare`                                     | Every revision of the project; creates, copies, revises                             |
| Approver | `.approve`                                     | Every revision; review start, return, approve                                       |
| Manager  | `.manage`                                      | Every revision; edit any Draft, transfer owner, cancel, retire, change review dates |

`riskAssessmentAccess(principal, revision)` is the only place these rules live; the register query, the page, the history, comments, the action source `canView` and every notification recipient list use it.

### Register and My risk assessments (O-204)

The project tab shows by default one card per **series**: the Approved revision if there is one (with "Rev 2 in progress" when an open revision exists and the reader may see it), else the open revision. Counts: Draft, Awaiting approval, Approved, Review overdue, High residual (approved with a highest residual of High). Filters: status, kind, highest residual band, place, review overdue; "Show cancelled, retired and superseded". Search by number and title.

My risk assessments: **Mine** (owner or team, open revisions), **To approve** (Submitted on projects where I hold `.approve` and am not excluded), **Review due** (owner or `.manage`, review date within 30 days or past). A home tile shows the To approve count.

### Review date job (O-193)

Daily job `risk_assessments.review_due` (T-64): for each Approved, not Retired revision that is the current one of its series, notify the owner and `.manage` holders when the review date is 30 days away and when it is reached; idempotent key per revision and date; 3-day catch-up window.

### History and timeline

Every create, header change, team change, worksheet save (summary: steps / hazards / controls added, changed, removed), file change, transition, revision, review-date change, owner transfer and action raised is recorded (T-56). Timeline entries for drafts are visible only to the O-205 audience.

### Contract for other modules (T-100)

`RiskAssessmentDirectory`: `currentApproved(projectId, seriesId)`, `listApprovedForProject(projectId, { query, cursor })`, `describe(revisionId)`, `isUsable(revisionId, today)`. `registerRiskAssessmentUsage({ module, onSuperseded, onRetired })` for Sprint 13.

## Actors

Everyone on the project (readers), preparers (Site Engineer, Supervisor, Foreman, Safety Officer …), approvers (Project Manager, HSE Manager …), managers.

## Preconditions

- The project exists and the user can open it (PLT-19).
- The company risk matrix exists (PLT-34; the default is created on first read).

## User Flow

1. Project → **Risk assessments** → counts and cards.
2. Filter "Awaiting approval" → open RMX-02-RA-0003 Rev 0 → Approve sheet (US-063).
3. My risk assessments → Review due → RMX-02-RA-0001 Rev 2, review date in 12 days → Revise.

## Functional Requirements

The system shall:

1. Store each revision as its own row and refuse, by trigger, content updates to Approved and Superseded revisions and their child rows, and every `DELETE` of a revision.
2. Run `RISK_ASSESSMENT_WORKFLOW` with the guards above as conditional updates; supersede the previous revision in the approval batch.
3. Give numbers from the T-60 counter at creation, kept across revisions.
4. Apply `riskAssessmentAccess` to every read and write; hide drafts per O-205.
5. Register `PlaceUsage` (places used by any revision can't be deleted), the comment target, and the action source `risk_assessment`.
6. Provide the register counts and filters, My risk assessments tabs and the home tile count.
7. Run the daily review-due job.
8. Expose `RiskAssessmentDirectory` and the usage hooks.
9. Block every write in read-only mode (T-24).

## Validation Rules

O-201 limits; workflow guards above; review date between 1 month and 3 years after approval.

## Permission Rules

O-196 and the Visibility table. Company-wide roles act in every project (O-45).

## Database Impact

Tables of the overview's data model; `risk_assessment`: unique (`project_id`, `number`, `revision`), index (`series_id`, `revision`), partial unique index on `series_id` where status in (Draft, Submitted) and not cancelled (one open revision); triggers as FR-1; T-60 counter kind `risk_assessment`.

## API Requirements

- `GET /api/v1/projects/{projectId}/risk-assessments?status=&kind=&band=&placeId=&reviewOverdue=&show=&q=&cursor=` → `{ counts, items }`.
- `GET /api/v1/me/risk-assessments?tab=mine|to_approve|review_due`.
- `GET …/risk-assessments/{id}/history`; comments routes (T-63).
- `POST …/risk-assessments/{id}/review-start`, `POST …/risk-assessments/{id}/transitions`.

## UI Requirements

- Number and revision in `<bdi dir="ltr">`; status by word and icon, never colour alone; bands by word and colour.
- Cards at every width; the register is a card list on phone and a table from 1,024 px.
- "Review overdue · 12 days" chip; "Rev 2 in progress" chip.

## Error Handling

| Case                                       | Response                                     |
| ------------------------------------------ | -------------------------------------------- |
| Transition not allowed / lost race         | `409 RISK_ASSESSMENT_TRANSITION_NOT_ALLOWED` |
| Write on Approved / Superseded / Cancelled | `409 RISK_ASSESSMENT_LOCKED`                 |
| Not owner, team or manager                 | `403 RISK_ASSESSMENT_NOT_EDITOR`             |
| Draft requested by a reader                | `404` (drafts don't exist for them)          |
| Read-only company                          | `403 COMPANY_READ_ONLY`                      |

## Notifications

O-199 (PLT-35 sends `risk_assessment.review_due`; the other types belong to the stories).

## Audit Requirements

`risk_assessment.created`, `.updated`, `.worksheet_saved`, `.team_changed`, `.file_added`, `.file_removed`, `.submitted`, `.withdrawn`, `.returned`, `.approved`, `.superseded`, `.cancelled`, `.retired`, `.revised`, `.review_date_changed`, `.owner_transferred`, `.action_raised`; `risk_hazard_type.*` for settings.

## Acceptance Criteria

- Doc 23 rule "Every assessment belongs to one project": the project can't change after creation; a copy into another project is a new assessment.
- Doc 23 rule "Approved assessments become read-only": header, team, worksheet and files routes return `RISK_ASSESSMENT_LOCKED`, and a direct SQL update is refused by the trigger.
- A Worker sees approved RA-0003 Rev 0 while Rev 1 is a Draft, and doesn't see Rev 1 at all.
- The register shows one card per assessment with the right counts.
- The review-due job notifies once 30 days before and once on the date.

## Test Scenarios

- **Positive:** every transition; supersede on approval; register counts and filters; My tabs; job reminders and catch-up; directory `isUsable`.
- **Negative:** each refused transition and actor; lost race; drafts hidden from readers (list, page, history, comments); writes on locked revisions; delete trigger; read-only company; place in use.

## Future Improvements

Company template library; assessments shared across projects; offline reading of approved assessments; risk register reports and heat maps (Doc 30); calendar entries for review dates (Doc 31).
