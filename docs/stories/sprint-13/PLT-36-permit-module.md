# PLT-36 — Permit Module: Model, Workflow, Expiry, Numbering, Visibility, Register, Risk Assessment Links, Jobs

| Field    | Value                                                                                                                                                                                                                                        |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 14 Epic 07 — Permit Engine; Doc 21 "Epic 06", O-206)                                                                                                                                                                   |
| Priority | Must                                                                                                                                                                                                                                         |
| Status   | Approved                                                                                                                                                                                                                                     |
| Sources  | Product Book Doc 12 (all), Doc 21 business rules, Doc 07 §10; Master Rules "Module Independence", "Master Data"; review §4 rec. 2, 4, 5; D-12; T-57, T-60, T-63, T-76, T-78, T-93, T-100, T-101; T-103 – T-113; O-206 – O-208, O-220 – O-231 |

## Business Goal

One permit engine that every permit type runs on (Doc 12 §2), whose records can be trusted on site: what is shown as in force is approved, started and not expired, and nobody can quietly change a permit once work has been authorised.

## User Story

As a **Safety Officer**, I want every permit of my project in one register — which are in force now, which wait for approval, which expire soon — and to be sure an expired or suspended permit is never shown as in force, so that I know what high-risk work is happening and under whose authority.

## Description

### Records

A **permit** belongs to one project (Doc 12 §16) and pins one **template version** (T-104). Its child records: crew, risk assessment links, approvals (one per step decision per round, T-106), checks (answers per stage and occasion), extensions, suspensions, files. Permits are never deleted (trigger); a Closed permit refuses every content update (trigger, except the action list and comments being read).

### Workflow (T-105, O-207)

`PERMIT_WORKFLOW` in `packages/shared`:

| Transition        | From                              | To                                       | Actor                                                           | Guards                                                                                                          |
| ----------------- | --------------------------------- | ---------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `submit`          | Draft                             | Pending                                  | editor (requester, person in charge with `.request`, `.manage`) | request readiness (T-108); project accepts records or On Hold                                                   |
| `withdraw`        | Pending                           | Draft                                    | requester, `.manage`                                            | no signer has opened it                                                                                         |
| `request_changes` | Pending                           | Draft                                    | eligible signer of the current step                             | reason; voids the round                                                                                         |
| `reject`          | Pending                           | (Rejected flag)                          | eligible signer of the current step                             | reason; final                                                                                                   |
| `approve_step`    | Pending                           | Pending, or Approved after the last step | eligible signer of the current step                             | O-213 separation; conditions optional                                                                           |
| `activate`        | Approved                          | Active                                   | `.control`                                                      | window (O-216), activation readiness, conditions confirmed, crew briefed, links usable, project accepts records |
| `suspend`         | Active                            | (Suspended flag)                         | person in charge, `.control`, `.approve`                        | reason                                                                                                          |
| `resume`          | Active + Suspended                | Active                                   | `.control`                                                      | revalidation readiness, links usable, project accepts records                                                   |
| `extend`          | Active, not suspended             | Active                                   | `.control`                                                      | O-218 limits, revalidation readiness, links usable                                                              |
| `request_closure` | Active                            | (label)                                  | requester, person in charge                                     | —                                                                                                               |
| `close`           | Active (incl. suspended), Expired | Closed                                   | `.control`                                                      | closure readiness                                                                                               |
| `expire`          | Approved, Active                  | Expired                                  | system (job, T-107)                                             | `now ≥ ends_at`                                                                                                 |
| `cancel`          | Draft, Pending, Approved          | (Cancelled flag)                         | requester (Draft, Pending), `.manage`                           | reason; never Active                                                                                            |

Labels: "Under review" (a signer opened the current step), "Step 2 of 2 — Approval", "Changes requested: …" (on Draft after a return, until resubmitted), "Closure requested", "Suspended", "Expiring in 45 min", "Expired, closed out". Every transition is a conditional update on `status`, `version` and the writer's `updated_at` / `updated_by`.

### Effective status (T-107)

`effectivePermitStatus(permit, now)`: Approved or Active with `now ≥ ends_at` → Expired. Used by every read (register, board, page, `/me`), by every write guard (`409 PERMIT_EXPIRED`) and by the page's countdown. "In force" = effective Active and not suspended.

### Expiry job (T-107, O-220)

`permits.expiry` on the 15-minute cron: (1) Approved and Active permits with `ends_at ≤ now` → Expired (`expired_at = ends_at`), audit, timeline, `permit.expired`; (2) Active permits within their template's notice time → `permit.expiring` once (key: permit id + `ends_at`). Idempotent, batch-limited per run, independent of the daily jobs.

### Numbering (T-109)

`{project code}-PTW-{0001}` from the T-60 counter (kind `permit`) at creation; shown with the template name: `RMX-02-PTW-0014 · Hot work`.

### Visibility (T-111, O-223)

`permitAccess(principal, permit, granted)` decides view and every right. Approved, Active, Expired and Closed permits: every `.view` holder. Draft, Pending, Cancelled, Rejected: requester, person in charge, crew users, eligible signers of the permit's steps (role on the project and `.approve`), `.control`, `.manage`. The same function filters the register, `/me/permits`, the board, the action source, the comment target and notification recipients. Timeline entries of non-approved permits stay off the project timeline (the Sprint 12 pattern); from approval on they reach it.

### Register, board and My permits (O-230)

Counts, filters and cards as in O-230; default view: every permit not final plus those closed or expired in the last 7 days; "Show all" includes older, cancelled and rejected ones. The **board** lists permits in force now and suspended ones, grouped by Area, with type, number, person in charge and time left. **My permits**: Mine, To approve, To issue / close.

### Nearby permits (O-231)

`GET …/permits/{id}/nearby` → other permits of the project in the same Area, Approved or Active, whose time windows overlap; shown as a hint, never a block.

### Risk assessment links (T-110)

Registered usage `permit`: on `onSuperseded` / `onRetired` of a linked revision, open permits (Draft, Pending, Approved) get `risk_assessment_attention = true` and `permit.risk_assessment_changed` goes to the requester and person in charge; Active permits get the notice for the person in charge and `.control` holders, and keep running. The flag clears when the links are updated (Draft) or — for Pending and Approved — the permit is returned (request changes) or, for Approved, the requester re-links through `PUT …/risk-assessments` (allowed on Approved only to replace a superseded or retired link with the **current revision of the same series**; recorded; approvals stand).

### Actions (T-113)

Source `permit`; `describe` → number and type, link to the permit; `canView` through `permitAccess`. Raised from Active, Expired or Closed permits by `projects.actions.create`; the permit's version and status don't change.

### History and timeline

History lists every change: created, edited (fields changed), crew, links, files, each check occasion with readings, submits, review starts, step decisions with conditions, activation, suspensions, extensions, closure, expiry, cancel, reject, actions raised, risk assessment notices.

## Actors

Every project role (read), requesters, signers, issuers (`.control`), managers, the system (expiry job).

## Preconditions

- Sprint 12 risk assessment module and its directory; the T-60 counter; the 15-minute cron.

## User Flow

1. Safety Officer opens **Permits** → "In force 3 · Suspended 1 · Pending approval 2 · Expiring within 2 h 1".
2. Opens the **In force now** board: Zone B — RMX-02-PTW-0014 Hot work, 1 h 20 min left.
3. At 16:00 the permit's end passes; the card shows **Expired** at once; the job records it within 15 minutes and notifies the person in charge.

## Functional Requirements

The system shall:

1. Store permits, their child records and templates as in the data model; refuse `DELETE` on `permit` and content updates on Closed permits by trigger.
2. Apply transitions only through `PERMIT_WORKFLOW` with conditional updates.
3. Compute the effective status on every read and write; expire permits through the 15-minute job and send expiring and expired notices once.
4. Number permits per project at creation.
5. Decide visibility and rights only through `permitAccess`.
6. Provide the register, counts, board, `/me` tabs and nearby permits.
7. Register the risk assessment usage hooks and the action source; register `PlaceUsage`.
8. Record history, audit and timeline entries for every change, in the same batch.

## Validation Rules

See O-228. List filters validated by a shared Zod schema; `limit` ≤ 50.

## Permission Rules

`projects.permits.view` for the register and board (drafts per O-223); the rest per transition (table above) and O-222.

## Database Impact

Tables of the overview's data model; indexes on (`project_id`, `status`), (`project_id`, `ends_at`) for the job and the board, (`company_id`, `requester_id`), (`permit_id`) on every child table; counter kind `permit`; triggers.

## API Requirements

- `GET /api/v1/projects/{projectId}/permits?filter=in_force|suspended|pending|approved|expiring|closed_today&category=&template=&place=&date=&mine=&all=&search=&offset=&limit=` → cards and counts.
- `GET …/permits/board`; `GET /api/v1/me/permits?tab=mine|to_approve|to_control`.
- `GET …/permits/{id}` → the permit with `effectiveStatus`, the pinned version's content, the rights from `permitAccess`, readiness for the next stage.
- `GET …/permits/{id}/nearby`, `GET …/permits/{id}/history`, comments, `POST …/permits/{id}/actions`.

## UI Requirements

- Status is shown as a word and an icon, never colour alone; "In force" uses a filled badge, Suspended a striped one with the word.
- Times with the zone name, in `<bdi dir="ltr">`; countdowns update every minute without re-rendering the page.
- Cards at every width; the board is a list of Area sections on a phone.

## Error Handling

| Case                                          | Response                            |
| --------------------------------------------- | ----------------------------------- |
| Write on a Closed permit                      | `409 PERMIT_LOCKED`                 |
| Transition not allowed / lost race            | `409 PERMIT_TRANSITION_NOT_ALLOWED` |
| Write needing Active/Approved after `ends_at` | `409 PERMIT_EXPIRED`                |
| Stale version                                 | `409 CONFLICT`                      |
| Not allowed to see                            | `404 NOT_FOUND`                     |

## Notifications

All of O-226; `permit.expiring` and `permit.expired` from the job.

## Audit Requirements

`permit.created`, `.copied`, `.updated`, `.crew_changed`, `.risk_assessments_changed`, `.file_added`, `.submitted`, `.withdrawn`, `.review_started`, `.step_approved`, `.changes_requested`, `.rejected`, `.approved`, `.activated`, `.suspended`, `.resumed`, `.extended`, `.closure_requested`, `.closed`, `.expired`, `.cancelled`, `.risk_assessment_attention`; `permit_template.created`, `.updated`, `.published`, `.duplicated`, `.retired`, `.reactivated`.

## Acceptance Criteria

- Doc 12 §16: every permit belongs to one project; uses one template version; active permits can't be deleted; closed permits are read-only; required approvals complete before activation; history unchanged.
- Doc 21: work can't be marked active before approval; expired permits become inactive automatically; closed permits can't be edited; all approval actions recorded.
- A permit whose end time passed is shown and treated as Expired before the job runs.
- A Worker sees active permits on the board but no drafts.

## Test Scenarios

- **Positive:** register counts and filters; board grouping; `/me` tabs; expiry job (expire, notices once, re-armed after extension); effective status between runs; numbering; nearby permits; action from a Closed permit; supersede and retire hooks.
- **Negative:** delete refused (SQL); write on Closed (route and SQL); write after `ends_at`; drafts hidden from a Worker (register, page, comments, notifications); stale version; read-only company.

## Future Improvements

Conflicting-permit rules; QR verification of the printed permit; offline reading of permits in force; SMS / push for expiry and suspension; permit statistics (Doc 12 §15) in the Reports sprint.
