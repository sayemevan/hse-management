# PLT-40 — Equipment Module: Model, Availability, Visibility, Daily Job, History Protection

| Field    | Value                                                                                                                                                                 |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 25 — Epic 10: Equipment Inspection)                                                                                                             |
| Priority | Must                                                                                                                                                                  |
| Status   | Approved                                                                                                                                                              |
| Sources  | Doc 25 (all); Doc 31 "Equipment Inspection Due"; Master Rules "Module Independence", "Equipment Categories"; T-128, T-132 – T-139; O-267, O-268, O-275, O-279 – O-284 |

## Business Goal

Anyone on site can answer "may I use this machine?" in one look, and the answer is the same on every page and every project.

## User Story

As a **Safety Officer**, I want one list of the equipment on my project showing what must not be used and what is due, so that I deal with those items first.

## Description

### Availability (T-132)

`equipmentAvailability(equipment, openHolds)` in `packages/shared`:

| Result          | When                   | Shown as                                 |
| --------------- | ---------------------- | ---------------------------------------- |
| **Retired**     | `retired_at` set       | "Retired"                                |
| **Unavailable** | at least one open hold | "Do not use" and the reason of each hold |
| **Available**   | otherwise              | "Available"                              |

**Warnings** are shown beside availability and never change it (O-275): Inspection overdue, Inspection due soon, Certificate expired, Certificate expiring, Certificate missing, Never inspected.

### Visibility (T-139)

`equipmentAccess`:

- **Company-wide**: `equipment.manage` sees and manages every item.
- **By project**: a person sees an item while it is **assigned today** to a project where they hold `.view`. When the assignment ends the item leaves the project's list, but that project's inspections stay (they are project records).
- `.manage`, `.report` and `.release` count on **any** project where the item is assigned today. Every change is audited with the project it was made from.
- Work done on other projects: summary only (O-282).

### Project tab

Counts, each a filter: **Do not use**, **Inspection overdue**, **Due soon**, **Certificates** (expired, expiring or missing), **All**. Order: Unavailable first, then overdue, then by asset code. Search matches asset code, name and serial number with `normalizeSearchText` (T-52).

### Daily job `equipment.due` (T-137, O-279)

Per company after midnight in its time zone, for equipment that is not retired:

| Notice                           | Once per                          |
| -------------------------------- | --------------------------------- |
| `equipment.inspection_due`       | schedule and due date             |
| `equipment.inspection_overdue`   | schedule and due date             |
| `equipment.certificate_expiring` | certificate and threshold (30, 7) |
| `equipment.certificate_expired`  | certificate                       |

One digest per person, project and type ("3 items on RMX-02 have an overdue inspection"), opening the tab with that filter. An item on two projects is in both digests. A schedule with notice 0 sends no "due" notice, only "overdue". Reminder keys and notifications are committed together.

### History protection (T-136)

Triggers refuse `DELETE` on `equipment`, `equipment_assignment`, `equipment_certificate`, `equipment_maintenance` and `equipment_hold`. They also refuse changes to a hold's opening facts, to a closed hold, and to a maintenance record except voiding it.

### Module contract

`index.ts` exports the routes, the job and `EquipmentDirectory` (`listForProject`, `availability`). It registers the inspection subject (PLT-39), the action source `equipment` (records are holds, US-100) and `PlaceUsage` for assignment places.

## Actors

All project roles (view), equipment managers, the daily job, the inspection engine.

## Preconditions

- PLT-39; permissions seeded.

## User Flow

1. The Safety Officer opens RMX-02 → **Equipment** → "Do not use 1 · Overdue 2 · Due soon 4".
2. Taps **Overdue** → two cards, each with **Start inspection**.

## Functional Requirements

The system shall:

1. Work out availability and warnings with the shared functions on every page.
2. Show an item on every project where it is assigned today, with the same availability.
3. Apply `equipmentAccess` in every route, the job, the action source and the inspection subject.
4. Send each notice once, only to people who can still view the item (T-41).
5. Refuse deletes and changes of facts in SQL.
6. Refuse every write for a read-only company (T-24).

## Validation Rules

Dates are calendar dates in the company time zone. Paging limits as in earlier registers (25, up to 100).

## Permission Rules

As the overview's permission table (O-281). Archived projects are read-only. On an **On Hold** project, holds, releases, certificates and maintenance can be recorded; registering and assigning need a project that accepts records (O-50, O-181).

## Database Impact

Tables of T-128, all with `company_id` and audit columns. Unique (`company_id`, `code_key`) on `equipment`. Indexes: `equipment_assignment` (`project_id`, `to_on`) and (`equipment_id`); `equipment_schedule` (`active`, `next_due_on`); `equipment_certificate` (`equipment_id`, `expires_on`); `equipment_hold` (`equipment_id`, `closed_at`), and unique `inspection_id` where the hold is open.

## API Requirements

- `GET /api/v1/projects/{projectId}/equipment`, `GET …/equipment/counts`, `GET …/equipment/{id}`.

The detail returns availability, open holds, warnings, current projects, schedules, certificates and the caller's `access`.

## UI Requirements

- Card: asset code in `<bdi dir="ltr">`, name, category, place, availability with icon and words, and at most two warnings with "+1".
- Banner on the equipment page in words: "Do not use — failed inspection RMX-02-INS-0044, 30 Dec".

## Error Handling

| Case                           | Response                                            |
| ------------------------------ | --------------------------------------------------- |
| Item not visible to the caller | `404`                                               |
| Item no longer on this project | `404`, or `409 EQUIPMENT_NOT_ON_PROJECT` on a write |
| Stale version                  | `409 CONFLICT`                                      |
| Write on an archived project   | `409 PROJECT_ARCHIVED`                              |

## Notifications

The four digests above; `equipment.unavailable` and `equipment.released` are in US-100.

## Audit Requirements

Every write in the module has an audit entry and an activity entry (`entity_type = equipment`). Project timeline: registered, assigned, assignment ended, unavailable, released, retired.

## Acceptance Criteria

- Doc 25 rule 1: an item belongs to one company and is invisible to others.
- Doc 25 rule 4: with two open holds, releasing one leaves the item Unavailable on every project.
- A job failure never loses a notice: the next run sends it.
- Deleting any history row fails in SQL.

## Test Scenarios

- **Positive:** availability and warnings; counts equal the filtered lists; a shared item on two projects; the digest per person; the job run twice sends once.
- **Negative:** view after the assignment ended; Client reporting; another company's id; job skips retired, unassigned and archived; delete in SQL; read-only company.

## Future Improvements

Dashboard tiles (Sprint 18); calendar entries (Sprint 19); QR labels.
