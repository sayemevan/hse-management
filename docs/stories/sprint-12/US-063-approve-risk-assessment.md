# US-063 — Approve Risk Assessment

| Field    | Value                                                                                                                                                                                                 |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 09 — Risk Assessment (Doc 14; Doc 23 "Epic 08", O-183)                                                                                                                                           |
| Priority | Must                                                                                                                                                                                                  |
| Status   | Approved                                                                                                                                                                                              |
| Sources  | Product Book Doc 23 "Review & Approval", "Revision History", business rule "Approved assessments become read-only"; Doc 07 §10; Doc 12 §9; T-95–T-97, T-100; O-184, O-185, O-192, O-193, O-199, O-200 |

## Business Goal

Nobody starts high-risk work on an assessment that only its author has read: someone with the authority to accept the risk reviews it, approves it or sends it back, and what was approved can't change afterwards (Doc 23 "Review → Approve", "Approved assessments become read-only").

## User Story

As a **Project Manager**, I want to review a submitted JSA, see its highest risks and remaining risks at a glance, and approve it or return it with a reason, so that work starts only on assessments I accept — and when the method changes, a new revision goes through the same review.

## Description

**Submit** (owner, team users with `.prepare`, or `.manage`): the readiness panel must be empty (T-97, `422 RISK_ASSESSMENT_INCOMPLETE` with the parts otherwise); for Rev 1 and later, a **change note** (5–1,000, "What changed in this revision") is required. Status → **Submitted**; approvers are notified (`risk_assessment.submitted`, O-199). The worksheet becomes read-only for editors.

**Withdraw**: the submitter (or `.manage`) takes it back to Draft until an approver opens it.

**Review** (holders of `projects.risk_assessments.approve` who are not the owner, a team member or the submitter, O-192): opening the **Approve** sheet sets "Under review". The sheet shows:

- the header, team, attachments, matrix version (and "current: 3" if newer);
- a summary: hazards by initial band → residual band (e.g. "Critical 1 → 0, High 2 → 1, Medium 2 → 4"), the Additional controls with responsible people, and for revisions the change note and a **comparison with the approved revision** (steps, hazards and controls added, changed, removed);
- the **review date** (default 12 months, 1 month – 3 years, O-193);
- an **approval note** — required when the highest residual band is **High** (`422 RISK_ASSESSMENT_APPROVAL_NOTE_REQUIRED`).

Decisions:

- **Approve** → **Approved**: `approved_at/by`, review date, note; the previous Approved revision of the series becomes **Superseded** in the same batch (T-95); owner and team notified. **Refused** when any residual band is **Critical** (`409 RISK_ASSESSMENT_RESIDUAL_CRITICAL`), with the hazards listed.
- **Return** → **Draft** with a reason (5–1,000), shown on the page as "Returned by … : reason" until the next submit; owner and team notified.

Self-approval: the approver may not be the owner, a team member or the submitter (`403 RISK_ASSESSMENT_SELF_APPROVAL`). A company-wide role (O-45) may approve their own assessment only when no other user on the project holds `.approve` — recorded as "Self-approved".

**Approved** revisions are read-only (Doc 23): header, team, worksheet, files and comments are locked (`RISK_ASSESSMENT_LOCKED`, O-200). The page shows "Approved on 2 Dec by … · Review by 2 Dec 2027" and offers **Print** (O-202), **Revise** and, for `.manage`, **Change review date** and **Retire**.

**Revise** (`.prepare`, O-185): from the current Approved revision (not Retired, no open revision in the series) → a new **Draft Rev n+1** owned by the reviser, copying header, team, steps, hazards, controls (with `origin_control_id`) and file links, pinning the **current** matrix (ratings re-scored or cleared, O-195). The approved revision stays in force (and `isUsable`) until the new one is approved. Cancelling the revision draft leaves it in force.

**Revisions panel**: every revision of the series with status, dates, approver and change note; readers see Approved, Superseded and Retired ones, the O-205 audience also open and cancelled ones.

**Retire** (`.manage`): an Approved revision with no open revision → flag Retired with a reason ("Lifting completed", 5–500); it stays readable, leaves the default register view, and `isUsable` becomes false.

**Change review date** (`.manage`, Approved): a new date within the O-193 range, with a reason; reminders re-keyed.

**Cancel** (owner on Draft, `.manage` on Draft or Submitted): flag with a reason (5–1,000); a cancelled Rev 0 keeps its number; the series has no current revision.

## Actors

Preparers (submit, withdraw, revise), approvers (review, approve, return), managers (cancel, retire, review date), readers.

## Preconditions

- Submit: Draft, caller is an editor, project accepts records or is On Hold.
- Approve / return: Submitted; caller holds `.approve` and is not excluded.
- Revise: current revision Approved, not Retired; no open revision.

## User Flow

1. Site Engineer → **Submit** RMX-02-RA-0003 Rev 0.
2. Project Manager (notification) → **Review** → summary "Critical 1 → 0, High 2 → 1" → **Return**: "Add the exclusion zone to step 2".
3. Site Engineer fixes and submits again.
4. Project Manager → review date 2 Dec 2027 → note "High residual on unrigging accepted with harness and rescue plan" → **Approve**.
5. Six months later the crane changes → Site Engineer **Revise** → Rev 1 (Draft), change note "Crawler crane replaced by mobile crane" → submit → approve → Rev 0 Superseded.

## Functional Requirements

The system shall:

1. Run submit, withdraw, review start, return, approve, cancel and retire as `RISK_ASSESSMENT_WORKFLOW` transitions with conditional updates.
2. Re-run readiness on submit and approve; refuse approval with a Critical residual; require the note for a High residual; require the change note for Rev ≥ 1.
3. Enforce the self-approval rule and the company-wide fallback.
4. On approve: set the review date, supersede the previous Approved revision, call the usage hooks (T-100), lock comments, notify — one batch.
5. On Revise: create the new revision with the copies of T-95, the current matrix per O-195, file links without new storage, and `origin_control_id` links.
6. Allow at most one open revision per series (`409 RISK_ASSESSMENT_REVISION_OPEN`).
7. Provide the revisions list and the comparison between a revision and the approved one.
8. Refuse every write to Approved, Superseded and Cancelled revisions except retire, review date and actions (US-062).

## Validation Rules

Change note 5–1,000 (Rev ≥ 1); approval note 10–1,000 (required for High residual); return and cancel reasons 5–1,000; retire reason 5–500; review date 1 month – 3 years after approval.

## Permission Rules

Submit: editors. Withdraw: submitter or `.manage`. Review start, approve, return: `.approve`, not owner / team member / submitter (fallback above). Cancel: owner (Draft) or `.manage`. Retire, review date: `.manage`. Revise: `.prepare`.

## Database Impact

`risk_assessment`: `submitted_at/by`, `review_started_at/by`, `returned_at/by/reason`, `approved_at/by`, `approval_note`, `self_approved`, `review_due_on`, `change_note`, `superseded_at`, `superseded_by_id`, `cancelled*`, `retired*`.

## API Requirements

- `POST /api/v1/projects/{projectId}/risk-assessments/{id}/review-start`.
- `POST …/risk-assessments/{id}/transitions` `{ to: 'submit', version, changeNote? }` · `{ to: 'withdraw' }` · `{ to: 'return', reason }` · `{ to: 'approve', version, reviewDueOn, note? }` · `{ to: 'cancel', reason }` · `{ to: 'retire', reason }`.
- `POST …/risk-assessments/{id}/revisions` → the new Draft revision.
- `GET …/risk-assessments/{id}/revisions`; `GET …/risk-assessments/{id}/compare?with={revisionId}`.
- `PATCH …/risk-assessments/{id}/review-date` `{ reviewDueOn, reason }`.

## UI Requirements

- The submit / approve bar is fixed at the bottom on phone; the Approve sheet is full-screen on phone.
- Band summary as words and numbers ("High 2 → 1"), not only coloured bars.
- Comparison marks added, changed and removed rows with words ("Added", "Changed", "Removed"), not colour alone.
- Approved and superseded revisions show their state in a banner; edit controls are gone, not disabled.

## Error Handling

| Case                                   | Response                                     |
| -------------------------------------- | -------------------------------------------- |
| Readiness incomplete                   | `422 RISK_ASSESSMENT_INCOMPLETE` (parts)     |
| Change note missing (Rev ≥ 1)          | `422 VALIDATION_FAILED`                      |
| Residual Critical                      | `409 RISK_ASSESSMENT_RESIDUAL_CRITICAL`      |
| Note missing for High residual         | `422 RISK_ASSESSMENT_APPROVAL_NOTE_REQUIRED` |
| Approver is owner / team / submitter   | `403 RISK_ASSESSMENT_SELF_APPROVAL`          |
| Withdraw after review start; lost race | `409 RISK_ASSESSMENT_TRANSITION_NOT_ALLOWED` |
| Second open revision                   | `409 RISK_ASSESSMENT_REVISION_OPEN`          |
| Write on an approved revision          | `409 RISK_ASSESSMENT_LOCKED`                 |

## Notifications

`risk_assessment.submitted`, `.approved`, `.returned` (O-199); `.review_due` from the job (PLT-35).

## Audit Requirements

`risk_assessment.submitted`, `.withdrawn`, `.review_started`, `.returned`, `.approved` (review date, highest bands, self-approved), `.superseded`, `.revised` (from revision), `.cancelled`, `.retired`, `.review_date_changed`.

## Acceptance Criteria

- Doc 23 rule "Approved assessments become read-only": after approval every content write is refused.
- The Site Engineer who prepared the JSA, and a Supervisor on its team, can't approve it even if they hold `.approve`.
- A JSA with a Critical residual can't be approved; with a High residual, approval needs a note.
- Rev 0 stays Approved and visible to Workers while Rev 1 is drafted and submitted; approving Rev 1 makes Rev 0 Superseded in the same request.
- A returned JSA shows the reason until it is submitted again.

## Test Scenarios

- **Positive:** submit; withdraw; return and resubmit; approve with and without note; supersede; revise with same-size and changed matrix; comparison; retire; review date change; cancel a revision draft (previous stays in force); company-wide self-approval fallback.
- **Negative:** incomplete submit; missing change note; self-approval (owner, team, submitter); Critical residual; missing note; withdraw after review start; two approvers racing; second open revision; revise a retired revision; writes after approval; read-only company.

## Future Improvements

Multi-level approval (e.g. HSE then Project Manager) for High residual risk; client sign-off; worker acknowledgement of approved assessments (Toolbox Talk); automatic revision request when a linked permit or safety event shows the assessment was wrong.
