# US-100 — Unsafe Equipment

| Field    | Value                                                                                                                              |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 10 — Equipment Inspection (Doc 25 rule 4 and "Continue Use or Remove from Service"; story added, O-263)                       |
| Priority | Must                                                                                                                               |
| Status   | Approved                                                                                                                           |
| Sources  | Doc 25 rule 4, "Final Principle", "Dependencies: Action Management"; T-57, T-130 – T-132, T-136; O-267, O-269, O-270, O-276, O-279 |

## Business Goal

"Unsafe equipment should never be used on site." A machine is stopped the moment a problem is found, and comes back only when someone shows it is safe.

## User Story

As a **Worker**, I want to report that a machine is unsafe, so that nobody else uses it.
As a **Safety Officer**, I want proof before a machine returns to service, so that a fault isn't simply clicked away.

## Description

### How a hold starts

| Kind                  | Started by                                                                          |
| --------------------- | ----------------------------------------------------------------------------------- |
| **Failed inspection** | The system, when an inspection with verdict `unsafe` is submitted (O-270)           |
| **Reported unsafe**   | A holder of `projects.equipment.report`: what is wrong (5–1,000) and up to 5 photos |

Any open hold makes the item **Unavailable on all its projects** (T-132, O-267). An item can have several. The same inspection has at most one open hold.

A failed inspection that syncs late still starts a hold, even if a newer safe inspection exists: the server can't know which one is right, so a person decides. That newer inspection can be the evidence if it was carried out after the failed one.

### How a hold ends

**Corrected** (automatic): the inspection was returned, corrected, submitted and approved, and is no longer `unsafe`. Its own hold ends with it.

**Return to service** (`projects.equipment.release`), with a note (5–1,000) and evidence (O-276):

| Hold              | Evidence accepted                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Failed inspection | An **approved** inspection of the item, not `unsafe`, on the **same template** (any template if that one is retired), **started after** the failed one             |
| Reported unsafe   | An approved inspection started after the report that isn't `unsafe`; **or** a maintenance record from the day of the report or later; **or** "Reported by mistake" |

- **Two people**: the releaser can't be the inspector of the evidence inspection, the person who recorded the maintenance, or, for "Reported by mistake", the person who made the report.
- Open findings of the failed inspection are listed as a warning before confirming.
- Each hold is released on its own. The banner stays until the last one ends.

### Actions

From an open hold, holders of `projects.actions.create` can **Raise action** (source `equipment`, label "CR-07 · Reported unsafe"). Failed inspections already raise theirs from findings (US-039). Closing an action doesn't end a hold.

## Actors

Everyone on site with `.report`, releasers, the inspection engine.

## Preconditions

- Report: the item is on the project and not retired.
- Release: an open hold.

## User Flow

1. A worker opens `GR-12` "Angle grinder" → **Report unsafe** → "Guard is broken", photo → **Do not use** on every page.
2. The Safety Officer is notified, raises an action; the workshop fits a new guard; the Safety Officer records the repair.
3. The Project Manager opens the hold → **Return to service** → picks the repair record → note → confirm.

## Functional Requirements

The system shall:

1. Start a hold in the same batch as the unsafe submit.
2. Accept a report from any holder of `.report`, also when the item is already Unavailable.
3. End a corrected inspection's hold with the approval.
4. Release a hold only with valid evidence, by a second person.
5. Show who removed it, when and why, and who returned it with which evidence.
6. Notify the managers of every project where the item is now.

## Validation Rules

As the tables. The evidence must belong to the same item. The server checks it again at release.

## Permission Rules

Report: `projects.equipment.report`. Release: `projects.equipment.release` on any current project of the item. An item on no project: `equipment.manage` holders release it from the company register. Allowed on On Hold projects.

## Database Impact

`equipment_hold`: `kind`, `inspection_id`, `project_id`, `description`, `opened_at/by`, `closed_at/by`, `close_kind` (`corrected`, `released`), `close_note`, `evidence_kind` (`inspection`, `maintenance`, `mistake`), `evidence_id`, `version`. `equipment_file` (owner kind `hold`). Triggers per T-136.

## API Requirements

- `POST /api/v1/projects/{projectId}/equipment/{id}/report-unsafe` `{ description }`, then `POST …/holds/{holdId}/files`.
- `GET …/holds/{holdId}/evidence` (what can be used, and why not when nothing can).
- `POST …/holds/{holdId}/release` `{ version, note, evidence: { kind, id? } }`; the same under `/api/v1/equipment/{id}/holds/{holdId}/release` for an item on no project.
- `POST …/holds/{holdId}/actions`.

## UI Requirements

- Banner: "Do not use", each reason with date and person, in high contrast with an icon.
- **Report unsafe** is reachable in two taps from the project tab and needs only one text field.
- The Return to service sheet lists valid evidence. When there is none it says what is needed ("Inspect it again with Lifting equipment inspection") and offers **Start inspection**.

## Error Handling

| Case                       | Response                                                 |
| -------------------------- | -------------------------------------------------------- |
| No or invalid evidence     | `422 EQUIPMENT_EVIDENCE_REQUIRED` (with what is missing) |
| Releaser made the evidence | `403 EQUIPMENT_SELF_RELEASE`                             |
| Hold already closed        | `409 EQUIPMENT_HOLD_CLOSED`                              |
| Report on a retired item   | `409 EQUIPMENT_RETIRED`                                  |

## Notifications

`equipment.unavailable` (when a hold starts) and `equipment.released` (when the **last** hold ends): `.manage` and `.release` holders of every current project, except the actor. The person who reported it also gets `equipment.released`.

## Audit Requirements

`equipment.hold_opened`, `equipment.hold_corrected`, `equipment.hold_released` (evidence and note), `equipment.hold_action_raised`.

## Acceptance Criteria

- Doc 25 rule 4: unsafe equipment is Unavailable at once, on every project, until each reason is resolved with evidence.
- A machine can't be returned by the person who produced the evidence.
- An inspection from before the failure is never accepted as evidence.
- Holds can't be deleted or reopened, by route or in SQL.

## Test Scenarios

- **Positive:** hold from a failed inspection; corrected after return; release by re-inspection, maintenance and mistake; two holds; a shared item; an action from a hold; late sync.
- **Negative:** release without evidence; older inspection; wrong template; unapproved inspection; voided maintenance; same person; release twice; Client reporting; Supervisor releasing.

## Future Improvements

Offline reports; a printed "Do not use" tag; a warning when an unavailable item is named on a permit.
