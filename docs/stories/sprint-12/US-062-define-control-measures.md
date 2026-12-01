# US-062 — Define Control Measures

| Field    | Value                                                                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 09 — Risk Assessment (Doc 14; Doc 23 "Epic 08", O-183)                                                                                                         |
| Priority | Must                                                                                                                                                                |
| Status   | Approved                                                                                                                                                            |
| Sources  | Product Book Doc 23 "Control Measures", "Residual Risk", business rule "Control measures should be documented"; Doc 13; T-57, T-79, T-97, T-99, T-102; O-191, O-203 |

## Business Goal

Every hazard gets controls that bring its risk down to an acceptable level, recorded in the order of effectiveness, with the remaining risk stated honestly (Doc 23 "Control Measures", "Residual Risk").

## User Story

As a **Site Engineer**, I want to record the controls for each hazard — what is already in place and what must be added, by whom — and rate the risk that remains, so that the approver can see the work is safe enough to start.

## Description

Under each hazard, editors add **control measures** (1–20 per hazard, O-191):

- **Hierarchy level**: Elimination, Substitution, Engineering, Administrative, PPE — shown in this order with a short explanation of each;
- **Description** (3–1,000), e.g. "Exclusion zone with barriers and a banksman during slewing";
- **Status**: **Existing** (already in place) or **Additional** (to be put in place);
- for **Additional**: **responsible person** (a project user or a name, required) and **by when** (Before work starts, or a date; optional).

Controls of a hazard are listed by hierarchy level, then in the order entered.

**Residual rating**: after the controls, the editor rates the hazard again on the same pinned matrix (US-061 picker). The residual score may not be higher than the initial score (`422 RISK_ASSESSMENT_RESIDUAL_ABOVE_INITIAL`). The worksheet shows "20 Critical → 8 Medium". The header shows the **highest residual band**.

**Hints (non-blocking):**

- initial band High or Critical and every control Administrative or PPE → "Consider elimination, substitution or engineering controls.";
- residual band **Critical** → "An assessment with a Critical residual risk can't be approved. Add controls or change the method." (US-063);
- residual equal to initial with only Existing controls → "Residual risk unchanged — are more controls needed?".

Readiness items (T-97): a hazard without controls; without a residual rating; an Additional control without a responsible person.

**After approval — Raise action** (O-203, T-102): on an **Approved** revision, a holder of `projects.actions.create` can raise an action from an **Additional** control. The action sheet is the action engine's, pre-filled: title from the control (first 120 characters), description with the assessment number, step and hazard, owner = the responsible person when it is a user, due date = the control's date (or today + 7 days), type Preventive. The action's source is the control; the control shows "RMX-02-ACT-0041 · In progress". Raising never changes the revision's status or version. On a new revision, copied controls keep a link (`origin_control_id`) so their earlier actions stay visible.

## Actors

Editors (controls and residual ratings, Draft); action creators (actions from approved revisions); action owners.

## Preconditions

- Draft revision and an editor (controls, ratings).
- Approved, not Retired, revision; caller holds `projects.actions.create`; the project accepts actions (action engine rule) — for Raise action.

## User Flow

1. Hazard "Sling failure drops the load" (20 Critical) → **Add control**: Engineering, "Certified slings, inspected and tagged this month", Existing.
2. Add control: Administrative, "Lift plan approved; pre-lift check by the rigging foreman", Additional, responsible فاطمة الزهراني, Before work starts.
3. Add control: Administrative, "Exclusion zone under the load", Existing.
4. **Residual** → Unlikely × Catastrophic → 10 · High.
5. After approval, Safety Officer → control 2 → **Raise action** → RMX-02-ACT-0041.

## Functional Requirements

The system shall:

1. Save controls and residual ratings in the worksheet batch (T-99) with the limits and rules above.
2. Refuse a residual score above the initial score; recompute residual snapshots on the server.
3. Maintain the revision's highest residual band.
4. Register the action source `risk_assessment`: `canView` through `riskAssessmentAccess`, `describe` with number, revision, step and control ordinal, `onActionChanged` refreshing the control's action summary only.
5. Allow Raise action only on Approved, not Retired revisions and Additional controls; prepare the action with `ActionEngine.prepare` inside `withActionNumber`, in the risk assessment's batch.
6. Copy controls into new revisions with `origin_control_id`, and show actions of the origin chain on the control.

## Validation Rules

O-201: 1–20 controls per hazard; description 3–1,000; level one of five; status Existing / Additional; Additional needs a responsible user (who can view the project) or a name (2–120); date not before today when set; residual ≤ initial.

## Permission Rules

Controls and residual: editors on a Draft revision. Raise action: `projects.actions.create` and view of the revision (`.view` for an Approved one).

## Database Impact

`risk_assessment_control` (hazard, ordinal, `level`, description, `status`, `responsible_user_id`, `responsible_name`, `due_kind`, `due_on`, `origin_control_id`); `risk_assessment_hazard`: residual columns as the initial ones; `risk_assessment`: `highest_residual_band`.

## API Requirements

- Controls and `residual: { likelihood, consequence }` travel in `PUT …/worksheet`.
- `POST /api/v1/projects/{projectId}/risk-assessments/{id}/controls/{controlId}/actions` `{ title, description, ownerId, dueOn, priority, type }` → the action.

## UI Requirements

- Hierarchy level as a word (and an icon), never colour alone; Additional controls marked with a "To do" tag and the responsible person.
- "20 Critical → 10 High" pairs readable in Arabic (numbers in `<bdi dir="ltr">`).
- Raise action appears only for Additional controls of approved revisions, to users who may create actions.

## Error Handling

| Case                                             | Response                                              |
| ------------------------------------------------ | ----------------------------------------------------- |
| Residual above initial                           | `422 RISK_ASSESSMENT_RESIDUAL_ABOVE_INITIAL`          |
| 21st control                                     | `422 RISK_ASSESSMENT_LIMIT`                           |
| Additional without responsible                   | `422 VALIDATION_FAILED` (path)                        |
| Raise action on a Draft / Existing control       | `409 RISK_ASSESSMENT_TRANSITION_NOT_ALLOWED`          |
| Project doesn't accept actions (On Hold, closed) | action engine error (`PROJECT_NOT_ACCEPTING_RECORDS`) |

## Notifications

Action notifications come from the action engine (`action.assigned`).

## Audit Requirements

Part of `risk_assessment.worksheet_saved`; `risk_assessment.action_raised` (control, action number).

## Acceptance Criteria

- Doc 23 rule "Control measures should be documented": a hazard with no controls, or no residual rating, blocks submit.
- A residual of 20 on a hazard rated 16 initially is refused.
- An action raised from an Additional control of an approved JSA shows on the control with its status; the JSA is still Approved with the same version.
- On Rev 1, the copied control still shows the action raised on Rev 0.

## Test Scenarios

- **Positive:** each level and status; residual ratings; hints; highest residual band; raise action; action status on the control; origin link across revisions.
- **Negative:** residual above initial; limits; Additional without responsible; responsible user not on the project; raise action on a Draft, on an Existing control, on a retired revision, without `actions.create`, on an On Hold project.

## Future Improvements

Standard controls per hazard type; checking at approval that Additional "before work starts" controls are done (with the permit, Sprint 13); control effectiveness reviews.
