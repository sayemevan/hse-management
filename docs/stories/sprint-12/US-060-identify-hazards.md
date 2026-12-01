# US-060 — Identify Hazards

| Field    | Value                                                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Epic     | Epic 09 — Risk Assessment (Doc 14; Doc 23 "Epic 08", O-183)                                                                                                        |
| Priority | Must                                                                                                                                                               |
| Status   | Approved                                                                                                                                                           |
| Sources  | Product Book Doc 23 "Hazard Identification", "JSA", "JHA", business rule "At least one hazard"; Master Rules "Master Data"; T-97, T-99; O-187, O-189, O-190, O-201 |

## Business Goal

Break the work into the steps people actually do and name what can go wrong at each one, so that no step is assessed by guesswork (Doc 23 "structured hazard identification").

## User Story

As a **Site Engineer**, I want to list the job steps of the lift and, for each step, the hazards and who could be harmed, so that every hazard can be rated and controlled.

## Description

**Worksheet** (on the assessment page, Draft only, editors of US-059). The worksheet is a list of **steps** (JSA / JHA: "Job steps"; General: "Activities", O-187):

- **Step**: title (3–200), optional description (≤ 1,000), order (drag on desktop, Move up / Move down buttons everywhere). Up to 50 steps.
- Under each step, its **hazards** (1–20 per step, 200 per assessment):
  - **Hazard type** from the company list (O-189), searchable, in the user's language;
  - **Description** — what could go wrong and the harm (5–1,000), e.g. "Load swings and strikes a worker during slewing";
  - **Persons at risk**: one or more of Workers, Subcontractors, Visitors, Public, Others.
- Duplicate a step (with its hazards and controls) or a hazard (with its controls).

The worksheet autosaves (2 seconds after the last change, and on leaving the page) through one `PUT …/worksheet` with the revision's `version` (T-99). A stale version shows "Someone else changed this assessment — Reload"; unsaved changes are kept on screen for copying. Ratings (US-061) and controls (US-062) are part of the same worksheet.

The **readiness panel** (T-97) lists what is missing before submit: "No steps", "Step 3 has no hazards", and the rating and control items of US-061 and US-062. Each item links to the place in the worksheet.

**Hazard types** (settings, `risk_assessments.settings.manage`, O-189): add (names in English and Arabic, unique in both, `LIST_ITEM_NAME_TAKEN`), rename, reorder, deactivate. Deactivated types stay on existing hazards and can't be picked for new ones (`RISK_HAZARD_TYPE_INACTIVE`). Seeded on first use.

## Actors

Editors (owner, team users with `.prepare`, `.manage`); settings managers.

## Preconditions

- The revision is Draft and the caller is an editor.

## User Flow

1. Worksheet → **Add step** "Rig the beam" → **Add hazard**: Lifting operations, "Sling failure drops the load", Workers.
2. Add step "Lift and slew" → hazards: Falling objects (Workers, Subcontractors); Moving machinery (Workers).
3. Add step "Land and unrig" → hazard: Fall from height (Workers).
4. Readiness panel: "5 hazards without a rating".

## Functional Requirements

The system shall:

1. Save the whole worksheet in one batch, diffing rows by id: insert, update, re-order and delete steps, hazards and controls of the Draft revision; refuse ids belonging to another revision.
2. Enforce the limits and the active-type rule on save; accept incomplete content (readiness is checked at submit, T-97).
3. Record one history entry per save with counts of added, changed, removed and moved rows.
4. Provide the hazard-type list with the O-141 behaviour and seed it on first use.

## Validation Rules

O-201: steps ≤ 50, step title 3–200, description ≤ 1,000; hazards ≤ 20 per step and ≤ 200 in total; hazard description 5–1,000; persons at risk ≥ 1 of the five values; hazard type active and of the company.

## Permission Rules

Worksheet: editors on a Draft revision. Hazard types: `risk_assessments.settings.manage`; reading active types: `.prepare` on any project.

## Database Impact

`risk_assessment_step` (revision, ordinal, title, description), `risk_assessment_hazard` (step, ordinal, `hazard_type_id`, description, `persons_at_risk` JSON), `risk_hazard_type` (company, names, sort order, active).

## API Requirements

- `PUT /api/v1/projects/{projectId}/risk-assessments/{id}/worksheet` `{ version, steps: [{ id, title, description?, hazards: [{ id, hazardTypeId, description, personsAtRisk, initial?, residual?, controls: [...] }] }] }` → the saved worksheet, the new `version` and the readiness list.
- `GET`, `POST`, `PATCH /api/v1/risk-assessment-settings/hazard-types…`.

## UI Requirements

- Phone: step cards with hazard cards inside; desktop (≥ 1,024 px): a table with step, hazard, persons, initial, controls, residual columns.
- A "Saving… / Saved / Not saved — Retry" indicator by the title, in words.
- Hazard type names and the step order work right-to-left in Arabic.

## Error Handling

| Case                       | Response                                  |
| -------------------------- | ----------------------------------------- |
| Stale version              | `409 CONFLICT`                            |
| Limit exceeded             | `422 RISK_ASSESSMENT_LIMIT` (which limit) |
| Inactive hazard type       | `422 RISK_HAZARD_TYPE_INACTIVE`           |
| Revision not Draft         | `409 RISK_ASSESSMENT_LOCKED`              |
| Not an editor              | `403 RISK_ASSESSMENT_NOT_EDITOR`          |
| Duplicate hazard type name | `409 LIST_ITEM_NAME_TAKEN`                |

## Notifications

None.

## Audit Requirements

`risk_assessment.worksheet_saved` (counts), `risk_hazard_type.created`, `.updated`, `.deactivated`.

## Acceptance Criteria

- Doc 23 rule "At least one hazard must exist": an assessment with no hazards (or a step with none) can't be submitted, and the readiness panel says why.
- Two editors saving at once: the second gets "Reload" and loses nothing on screen.
- A deactivated hazard type stays on an existing hazard and is missing from the picker.

## Test Scenarios

- **Positive:** add, edit, reorder and remove steps and hazards; duplicate a step; hazard types add / rename / reorder / deactivate; seeding.
- **Negative:** stale version; 51st step; 21st hazard in a step; 201st hazard; inactive type; foreign row id; save on a Submitted revision; non-editor; duplicate type name.

## Future Improvements

Suggested hazards per hazard type and trade; a company hazard library with standard controls; photos per step.
