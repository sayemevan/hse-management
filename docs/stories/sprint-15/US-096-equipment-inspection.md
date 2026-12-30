# US-096 — Equipment Inspection

| Field    | Value                                                                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 10 — Equipment Inspection (Doc 25 "Equipment Inspection"; numbered per O-263)                                                                            |
| Priority | Must                                                                                                                                                          |
| Status   | Approved                                                                                                                                                      |
| Sources  | Doc 25 "Inspection Checklist", "Photo Evidence", "Perform Inspection → Record Findings → Approve"; D-11; US-033 – US-039; PLT-39; T-131, T-138; O-269 – O-272 |

## Business Goal

Each machine is checked with the right checklist, at the machine, with or without a signal, and the result says clearly whether it may be used.

## User Story

As an **Inspector**, I want to start an inspection from the machine in front of me, so that the result is recorded against that machine and nobody uses it if it failed.

## Description

The inspection itself is the Sprint 10 one: capture, photos, submit, review, findings and actions don't change. This story adds the equipment.

### Start and plan

- From the equipment page or card: **Start inspection** → the item's scheduled templates first (due ones on top), then all other active templates (O-272).
- From the existing **Start inspection** and **Plan inspection** screens: an optional **Equipment** picker by asset code or name.
- The place is filled from the item's assignment and can be changed.
- Allowed for **Available and Unavailable** items: a machine out of service must be re-inspected to come back. Refused for retired items and items not on the project.

### Verdict

The submit sheet shows the verdict before sending:

| Verdict              | Text on the sheet                                               | Effect                             |
| -------------------- | --------------------------------------------------------------- | ---------------------------------- |
| `safe`               | "Safe to use"                                                   | On approval: the schedule moves on |
| `safe_with_findings` | "Can be used. 2 findings to fix."                               | The same; findings become actions  |
| `unsafe`             | "Do not use. CR-07 will be marked unavailable when you submit." | On submit: hold (US-100)           |

The inspector doesn't choose the verdict; it follows from the answers (T-131).

### Offline (T-138)

The `project-equipment` pack is loaded with the project's other packs: items assigned today that are not retired, and their scheduled templates. Offline start works as for any inspection. An unsafe verdict shows "Do not use — not yet sent to others" until it syncs. On sync the server accepts the inspection when the item was on the project at any time in the last 7 days (O-118), so finished work isn't lost because an assignment ended.

### Starter templates (O-271)

Published, English and Arabic (Arabic wording supplied in the seed for PO review), in a new seeded inspection category **Equipment Inspection**. **C** = critical: a failure makes the equipment unsafe. A photo is required on every failure.

| Template (scoring, approval)                                  | Items                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mobile plant daily check** (Pass / Fail, no approval)       | Brakes and parking brake work **C** · Steering works **C** · No oil, fuel or hydraulic leaks **C** · Tyres or tracks in good condition · Horn, lights and reversing alarm work **C** · Mirrors and windows clean and unbroken · Seat belt works **C** · Guards in place **C** · Fire extinguisher in the cab, in date · Operator's licence seen **C**                                    |
| **Lifting equipment inspection** (Pass / Fail, approval)      | Safe working load marked and readable **C** · Hook and safety latch undamaged **C** · Wire ropes or chains free of broken wires, kinks and wear **C** · Limit switches and load indicator work **C** · Structure free of cracks and deformation **C** · Outriggers and pads sound **C** · Hydraulic system free of leaks **C** · Certificate available and valid · Load chart in the cab |
| **Portable power tool inspection** (Pass / Fail, no approval) | Casing undamaged **C** · Cable and plug undamaged **C** · Guard fitted and working **C** · Switch and trigger lock work **C** · Correct disc or bit fitted, in date **C** · Handle fitted and secure · Inspection tag readable                                                                                                                                                           |
| **Fire extinguisher inspection** (Pass / Fail, no approval)   | In its marked place and easy to reach · Pressure gauge in the green **C** · Safety pin and seal in place **C** · Hose and nozzle undamaged **C** · Body free of rust and dents · Instructions readable · Service tag in date **C**                                                                                                                                                       |

Companies edit, add to or retire them like any template.

## Actors

Inspectors (`projects.inspections.conduct`), planners (`.manage`), reviewers (`.approve`).

## Preconditions

- The item is on the project and not retired; the project accepts records.

## User Flow

1. Equipment → `CR-07` → **Start inspection** → Lifting equipment inspection.
2. "Hook and safety latch undamaged" → Fail, comment, photo.
3. **Submit** → "Do not use" → confirm. `CR-07` is Unavailable on every project.
4. The reviewer approves; the finding becomes an action.

## Functional Requirements

The system shall:

1. Start and plan inspections for an item, from the item or from the inspection screens.
2. Check that the item can be inspected on the project, online and on sync.
3. Show the verdict before submit, on the device, and store the server's own.
4. Apply the effect in the same batch as the submit or approval (PLT-39).
5. Seed the four templates once per company without changing anything the company made.
6. Provide the offline pack with an ETag.

## Validation Rules

As US-033 to US-038. One subject per inspection.

## Permission Rules

`projects.inspections.conduct` / `.manage` / `.approve`, plus `projects.equipment.view` to pick the item. No self-approval, as before.

## Database Impact

PLT-39 columns. The template seed is a separate step from the Sprint 10 seed, because that one stops when a company already has categories.

## API Requirements

- `POST /api/v1/projects/{projectId}/inspections` with `subject: { module: 'equipment', id }`.
- `GET /api/v1/projects/{projectId}/equipment/offline-pack` (ETag).

## UI Requirements

- Capture header: "CR-07 · Mobile crane 50 t".
- Critical items marked with an icon and the word "Critical".
- Verdict sheet in large text with an icon.

## Error Handling

| Case                                  | Response                         |
| ------------------------------------- | -------------------------------- |
| Item retired                          | `409 EQUIPMENT_RETIRED`          |
| Item not on this project              | `409 EQUIPMENT_NOT_ON_PROJECT`   |
| Not found or not visible              | `422 INSPECTION_SUBJECT_INVALID` |
| Template retired, version not allowed | As US-033                        |

An offline item refused on sync goes to "Needs attention" with the reason, and its answers and photos stay on the device (Sprint 9).

## Notifications

The existing inspection notifications, with the equipment label.

## Audit Requirements

As PLT-39.

## Acceptance Criteria

- A failed critical item makes the machine Unavailable when the inspection is submitted, before any review.
- The verdict on the phone, offline, equals the server's.
- An Unavailable item can be re-inspected.
- A company that already uses inspections gets the four templates once, and its own templates are untouched.

## Test Scenarios

- **Positive:** start from the item; plan; offline start and sync; each verdict; a template without approval; seed on a new and an existing company; name already taken.
- **Negative:** retired item; item on another project; no `.conduct`; sync 8 days after the assignment ended; Sprint 10 regression.

## Future Improvements

Scan a label to start; one round for many items; operator sign-off on daily checks.
