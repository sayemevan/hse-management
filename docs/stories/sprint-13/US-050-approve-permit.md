# US-050 — Approve Permit

| Field    | Value                                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Epic     | Epic 07 — Permit Engine (Doc 14; Doc 21 "Epic 06", O-206)                                                                                                                      |
| Priority | Must                                                                                                                                                                           |
| Status   | Approved                                                                                                                                                                       |
| Sources  | Product Book Doc 12 §7, §16 "Required approvals must be completed before activation"; Doc 21 "Approval Workflow", business rules; Doc 07 §10; D-12; T-105, T-106; O-213, O-215 |

## Business Goal

High-risk work is authorised by the people the company names for that type of work, in the order it sets, each one independently (Doc 12 §7 "Organizations should define approval sequences based on permit type"; Doc 07 §10 "approval rights should never be implied by edit permissions").

## User Story

As a **Project Manager**, I want to approve the final step of a hot work permit the Safety Officer has already reviewed, adding a condition the crew must follow, so that the permit becomes Approved and can be issued at the work front.

## Description

The pinned version's **approval steps** (1–5) are signed **in order** (T-106). For the current step, an eligible signer (O-213) can:

- **Approve step** with an optional comment (up to 1,000) and **conditions** (0–5 lines, 3–300 each, O-215). A `permit_approval` row (decision `approved`, step, round, user, time) is written. If more steps remain, `current_step` moves on and the next step's eligible signers are notified (`permit.approval_required`); after the **last step**, the permit becomes **Approved** (`approved_at`), and the requester, person in charge and `.control` holders are notified (`permit.approved`).
- **Request changes** or **Reject** (US-049).

**Separation of duties (O-213)**: the signer may not be the requester, the person in charge, a crew user, or the signer of another step in the same round. There is **no fallback**: if nobody eligible remains, the step waits, and `.manage` holders see "No eligible approver for step 2 — Approval (Project Manager, HSE Manager)" on the permit and in the register.

**Eligibility** is checked at the moment of signing: `.approve` on the project, and one of the step's roles on the project (company-wide roles count where listed, O-45). If a user's role changes while the permit is pending, the current rules apply.

**Approved** permit: content is locked (`409 PERMIT_LOCKED`) except crew (O-212), files (person in charge, `.control`), the T-110 re-link and cancel (by `.manage` only once Approved). The page shows "Approved — ready to issue from 07:45" and the approval steps with names, times and conditions.

## Actors

Eligible signers; requesters and persons in charge (notified).

## Preconditions

- Pending at step n; the caller is eligible and not excluded; the permit is not effectively Expired (an Approved-to-be permit past its end time can't be approved: `409 PERMIT_EXPIRED`).

## User Flow

1. Project Manager gets "RMX-02-PTW-0014 Hot work needs your approval (step 2 of 2)".
2. Opens it → sees "Safety review approved by Safety Officer, 2 Dec 15:10".
3. **Approve step** with condition "Fire watch until 16:30".
4. Permit **Approved**; the Supervisor (`.control`) is notified.

## Functional Requirements

The system shall:

1. Sign steps in order through `PERMIT_WORKFLOW` with conditional updates on `status`, `version`, `current_step` and `round`.
2. Enforce eligibility and separation of duties at signing time.
3. Store comment and conditions on the approval row; show conditions on the permit, the activation sheet and the printed permit.
4. Move to Approved after the last step in the same batch as its approval row.
5. Show "No eligible approver" to `.manage` when no user on the project can sign the current step.
6. Refuse approval after the permit's end time.

## Validation Rules

Comment ≤ 1,000; conditions ≤ 5, each 3–300.

## Permission Rules

`.approve` and an eligible role for the step; exclusions of O-213.

## Database Impact

`permit_approval` (`permit_id`, `step_key`, `step_index`, `round`, `decision`, `comment`, `conditions` JSON, `decided_by`, `decided_at`, `voided_at`); `permit`: `current_step`, `approved_at`.

## API Requirements

- `POST /api/v1/projects/{projectId}/permits/{id}/transitions` `{ to: 'approve_step', version, step, comment?, conditions? }` — `step` must equal the current step (guards against acting on a stale screen).

## UI Requirements

- The steps appear as a vertical list with the state in words ("Approved", "Waiting", "Under review by …"); the current step is marked with an icon and text, not colour alone.
- Conditions are entered as separate lines with Add / Remove buttons.
- "No eligible approver" banner for `.manage` with a link to the project members.

## Error Handling

| Case                           | Response                            |
| ------------------------------ | ----------------------------------- |
| Not eligible                   | `403 PERMIT_NOT_ELIGIBLE_APPROVER`  |
| Excluded person / second step  | `403 PERMIT_SELF_APPROVAL`          |
| Wrong or stale step; lost race | `409 PERMIT_TRANSITION_NOT_ALLOWED` |
| Past end time                  | `409 PERMIT_EXPIRED`                |

## Notifications

`permit.approval_required` (next step's signers), `permit.approved` (requester, person in charge, `.control`).

## Audit Requirements

`permit.step_approved` (step, round, conditions), `permit.approved` (all signers).

## Acceptance Criteria

- Doc 12 §16 and Doc 21: a permit can't be activated until every step is approved.
- The Safety Officer who signed step 1 can't sign step 2.
- Changing the template's steps after submission doesn't change the steps of the pending permit.
- Conditions entered at approval appear on the printed permit.

## Test Scenarios

- **Positive:** two-step and one-step templates; conditions; Client signing a step that lists Client; company-wide HSE Manager signing a step that lists HSE Manager.
- **Negative:** out-of-order step; ineligible role; Client on a step not listing Client; the same user for two steps; requester, person in charge, crew user; two signers racing; approval after end time; template changed meanwhile.

## Future Improvements

Parallel steps (any order); delegation; approval on behalf with a recorded reason; time limits per step with escalation.
