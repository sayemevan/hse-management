# PLT-39 — Inspection Subjects

| Field    | Value                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------ |
| Epic     | Platform enabler (Doc 25 — Epic 10: Equipment Inspection; extends PLT-32)                                          |
| Priority | Must                                                                                                               |
| Status   | Approved                                                                                                           |
| Sources  | Doc 25 "Dependencies: Inspection Engine"; Doc 32 "Equipment ➜ Inspection"; T-57, T-75 – T-83; T-129 – T-131, T-138 |

## Business Goal

One inspection engine serves places and things. A module can have its records inspected without copying the checklist, review, findings or offline capture.

## User Story

As the **platform**, I want an inspection to name the record it inspects and to tell that record's module what happened, so that a failed inspection changes the equipment in the same moment.

## Description

### The link

`inspection` gains four nullable columns:

| Column            | Rule                                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| `subject_module`  | Registered module name, e.g. `equipment`. Null together with `subject_id`                          |
| `subject_id`      | Record id in that module; no foreign key, as with action sources                                   |
| `subject_label`   | Snapshot at creation, e.g. "CR-07 · Mobile crane 50 t"                                             |
| `subject_verdict` | `safe`, `safe_with_findings`, `unsafe`; set by the server on submit, cleared on withdraw or return |

The subject is set at plan or start and never changes. A **follow-up** inspection keeps it. Existing inspections have none and behave as before.

### Registration

```ts
registerInspectionSubject({
  module: 'equipment',
  describe(db, companyId, subjectId),        // label and href, or null
  assertInspectable(input),                  // throws when this record can't be inspected here
  onInspectionChanged(input): Statement[],   // added to the inspection's batch
});
```

`assertInspectable` receives the project, the capture time and whether the write came from the outbox. The inspection module never imports a subject module (T-129).

### When the hook runs (T-130)

Once per batch, after the module has worked out all its own changes:

| Batch                                               | `moves`                                               |
| --------------------------------------------------- | ----------------------------------------------------- |
| Submit, template needs approval                     | `submit`                                              |
| Submit, no approval needed                          | `submit`, `approve`, and `close` when nothing is open |
| Approve                                             | `approve`, and `close` when nothing is open           |
| Withdraw, return, cancel                            | that move                                             |
| Last action of an approved inspection closed (T-79) | `close`                                               |

Input: `{ db, companyId, now, actorUserId, before, after, moves, verdict }`, where `after` is the final state. Plan, start, reassign and item saves don't call it.

### Verdict (T-131)

`equipmentVerdict(content, results)` in `packages/shared`:

1. any **critical** item with result Fail → `unsafe`, whatever the scoring method;
2. else `scoreInspection(...).outcome === 'fail'` → `unsafe`;
3. else any Fail → `safe_with_findings`;
4. else `safe`.

It is worked out for every inspection with a subject. An inspection without one stores null.

## Actors

The inspection module, subject modules, inspectors (through US-096), the sync engine.

## Preconditions

- Sprint 10 engine in place; the subject module registered at start-up.

## User Flow

None of its own. See US-096 and US-100.

## Functional Requirements

The system shall:

1. Accept an optional `subject { module, id }` on plan and start, online and offline.
2. Refuse an unknown module, an unknown record or a record `assertInspectable` rejects.
3. Store the label snapshot and the verdict.
4. Call the hook once per batch and commit its statements with the inspection's own, all or nothing.
5. Return `subject { module, id, label, href, verdict }` on the inspection and in lists, and filter lists by subject.
6. Show the subject to anyone who can view the inspection; `href` is null when they can't open the record.
7. Leave inspections without a subject unchanged.

## Validation Rules

`subject.module` must be registered; `subject.id` a UUID of the same company. The verdict is never accepted from a client.

## Permission Rules

Unchanged: `projects.inspections.*` decides who plans, starts and approves. The subject module adds its own rule in `assertInspectable`.

## Database Impact

Four columns on `inspection`; index (`subject_module`, `subject_id`, `submitted_at`). A trigger refuses changing `subject_module` or `subject_id` after insert.

## API Requirements

- `POST /api/v1/projects/{projectId}/inspections`: `subject?` in both modes.
- `GET …/inspections?subject=equipment:{id}`.
- Offline: `subject` is part of the start item's body. A client from before this sprint sends none, which stays valid (O-125).

## UI Requirements

The subject label appears under the template name on cards, the capture header and the inspection page, in `<bdi>`, linked when `href` is set. Outbox labels stay language-neutral (T-80).

## Error Handling

| Case                                    | Response                                      |
| --------------------------------------- | --------------------------------------------- |
| Unknown module or record                | `422 INSPECTION_SUBJECT_INVALID`              |
| The subject module refuses              | That module's code (e.g. `EQUIPMENT_RETIRED`) |
| The hook's statements fail in the batch | Nothing is saved; the usual error is returned |

## Notifications

None of its own. The existing inspection notifications add the subject label to their parameters.

## Audit Requirements

`inspection.planned` and `inspection.started` include the subject; `inspection.submitted` includes the verdict.

## Acceptance Criteria

- All Sprint 10 tests pass unchanged.
- An unsafe submit and the hold it causes are either both stored or neither.
- A template without approval calls the hook once, with the final status.
- A failed critical item is `unsafe` when scoring is None, Percentage or Pass / Fail.
- `modules/inspection` has no import from `modules/equipment`.

## Test Scenarios

- **Positive:** plan and start with a subject; offline replay creates one inspection and one hook effect; follow-up keeps the subject; list filter; every row of the hook table.
- **Negative:** unknown module; another company's record; changing the subject in SQL; a verdict sent by a client is ignored; a failing hook statement leaves the inspection In Progress.

## Future Improvements

Several subjects per inspection (all extinguishers on one floor); subjects for emergency equipment (Sprint 16) and permits.
