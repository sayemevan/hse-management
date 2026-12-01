# US-049 — Review Permit

| Field    | Value                                                                                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 07 — Permit Engine (Doc 14; Doc 21 "Epic 06", O-206)                                                                                                                          |
| Priority | Must                                                                                                                                                                               |
| Status   | Approved                                                                                                                                                                           |
| Sources  | Product Book Doc 12 §2 "Risk Review", §6 "Safety Review", §9; Doc 21 "Review Permit", "Request Changes", "Approve / Reject"; D-12; T-105, T-106, T-110; O-213, O-214, O-221, O-231 |

## Business Goal

A competent person checks every request before anyone authorises it — the place, the time, the crew, the precautions and the risk assessment — and either lets it go forward, sends it back with what to fix, or stops it (Doc 12 "Risk Review", Doc 21 "Request Changes").

## User Story

As a **Safety Officer**, I want to open a submitted hot work permit, see everything the requester planned and the risk assessment behind it, and either pass it to approval, ask for changes with a reason, or reject it, so that only sound requests reach the approver.

## Description

A Pending permit is at **step n of m** of its pinned version (T-106). The **review** is what any eligible signer of the current step does before deciding; on the seeded templates step 1 is called "Safety review".

**Open** (eligible signer of the current step, O-213): `POST …/review-start` sets "Under review by …" on the step (first opener only); from then the requester can't **withdraw**. Opening doesn't lock out other eligible signers; the first decision wins (conditional update).

The **Review sheet** shows:

- the header, place, times (and "starts in 18 h"), person in charge, contractor, equipment, fields;
- the **crew** with warnings (O-212);
- the **request checks** with answers;
- the **attachments** by slot;
- each **linked risk assessment**: number, revision, title, highest initial → residual band, review date, "Read" link (`RiskAssessmentDirectory.describe`); a warning if a link is no longer usable (T-110);
- **nearby permits** (O-231);
- earlier steps' decisions and conditions; earlier rounds' "Changes requested" reasons;
- the template version ("Hot Work v1; current v2").

Decisions (this story; **Approve step** is US-050):

- **Request changes** (reason 5–1,000): Pending → **Draft**; the round's approvals are voided (kept in history), the reason shows on the Draft as "Changes requested by … : reason" until resubmitted; the next submit starts **round n+1** at step 1. Requester and person in charge notified.
- **Reject** (reason 5–1,000): **Rejected** flag, final; requester and person in charge notified. The requester can copy it into a new request (US-048).

**Withdraw** (requester or `.manage`, Pending, nobody opened the current round): → Draft, no reason needed.

## Actors

Eligible signers of the current step (role listed by the step + `.approve`), requesters (withdraw), `.manage`.

## Preconditions

- Pending; the caller is eligible for the current step and not excluded (O-213).

## User Flow

1. Safety Officer gets "RMX-02-PTW-0014 Hot work submitted for Safety review".
2. Opens the permit → **Review** → reads the crew, checks and the linked JSA (highest residual High).
3. **Request changes**: "Name the fire watch and attach the hot work area layout."
4. Site Engineer sees the reason on the Draft, fixes it, resubmits (round 2).
5. Safety Officer approves step 1 (US-050).

## Functional Requirements

The system shall:

1. Record review start on the current step, once per step and round.
2. Refuse withdraw after review start (`409 PERMIT_TRANSITION_NOT_ALLOWED`).
3. Apply request changes and reject through `PERMIT_WORKFLOW`; void the round's approvals on request changes; start a new round on resubmit.
4. Show the linked assessments through `RiskAssessmentDirectory` and nearby permits.
5. Enforce eligibility and exclusions (O-213) for open, request changes and reject.

## Validation Rules

Reasons 5–1,000.

## Permission Rules

Open, request changes, reject: `.approve` **and** an eligible role for the current step; not the requester, person in charge, a crew user, or a signer of an earlier step of the same round. Withdraw: requester or `.manage`.

## Database Impact

`permit`: `current_step`, `round`, `review_started_at/by`, `changes_requested_reason/at/by`, `rejected_at/by/reason`. `permit_approval` rows with decision `changes_requested` or `rejected`; voided rows keep `voided_at`.

## API Requirements

- `POST /api/v1/projects/{projectId}/permits/{id}/review-start`.
- `POST …/permits/{id}/transitions` `{ to: 'request_changes', reason }` · `{ to: 'reject', reason }` · `{ to: 'withdraw' }`.

## UI Requirements

- The Review sheet is full-screen on a phone; the decision bar is fixed at the bottom with **Approve step**, **Request changes**, **Reject** (Reject asks for confirmation).
- Risk bands as words and numbers, not only colours.
- The Draft shows the changes-requested reason in a banner above the readiness panel.

## Error Handling

| Case                                                 | Response                            |
| ---------------------------------------------------- | ----------------------------------- |
| Not eligible for the step                            | `403 PERMIT_NOT_ELIGIBLE_APPROVER`  |
| Requester / person in charge / crew / earlier signer | `403 PERMIT_SELF_APPROVAL`          |
| Withdraw after review start; lost race               | `409 PERMIT_TRANSITION_NOT_ALLOWED` |
| Reason missing or too short                          | `422 VALIDATION_FAILED`             |

## Notifications

`permit.changes_requested`, `permit.rejected` (requester, person in charge).

## Audit Requirements

`permit.review_started` (step, round), `permit.changes_requested` (step, round, reason), `permit.rejected` (step, reason), `permit.withdrawn`.

## Acceptance Criteria

- Doc 21 "All approval actions must be recorded": every open, request changes and reject is in History with step and round.
- After "Request changes" the next submission is reviewed from step 1 again, and the earlier approvals are shown as voided.
- The Site Engineer who requested the permit can't review it even with `.approve` and an eligible role.
- A rejected permit can't be resubmitted; it can be copied.

## Test Scenarios

- **Positive:** open; request changes and resubmit (round 2 from step 1); reject; withdraw before open; history.
- **Negative:** ineligible role; requester / person in charge / crew user; withdraw after open; two signers racing; reject without reason; write after reject.

## Future Improvements

Inline comments on individual checks; review checklists for the reviewer; delegation while on leave.
