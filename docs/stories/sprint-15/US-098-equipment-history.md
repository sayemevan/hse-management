# US-098 — Equipment History

| Field    | Value                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 10 — Equipment Inspection (Doc 25 "Equipment History"; numbered per O-263)                                     |
| Priority | Must                                                                                                                |
| Status   | Approved                                                                                                            |
| Sources  | Doc 25 "Maintenance History", "Inspection History", "complete inspection history"; T-56, T-136; O-277, O-280, O-282 |

## Business Goal

After an accident, or when an auditor asks, the company can show everything that happened to a machine: checks, faults, repairs and where it worked.

## User Story

As an **Auditor**, I want the complete history of a machine on one page, so that I can see it was inspected and repaired as required.

## Description

### Inspections

All submitted inspections of the item, newest first: number, template, date, inspector, status, verdict, findings count. For projects the reader can't view: date, template, verdict and project code only (O-282). Planned and in-progress inspections are listed above, on the reader's own projects.

### Maintenance records (O-277)

`projects.equipment.manage` holders record work already done:

| Field       | Rule                                          |
| ----------- | --------------------------------------------- |
| Kind        | Preventive, Repair, Calibration, Modification |
| Done on     | Today or earlier, up to 365 days back         |
| Description | 5–2,000                                       |
| Done by     | 2–120, person or workshop                     |
| Reference   | Optional, 60 (job card or invoice number)     |
| Files       | Up to 5                                       |

A record can't be edited. A mistake is **voided** with a reason (5–500) and stays in the list, struck through and labelled "Voided". A record used as evidence for a return to service (US-100) can't be voided.

### Timeline

One list built from the activity entries (T-56): registered, details changed (old and new), assigned and moved, schedules, inspections submitted and approved with verdict, reports, removed from and returned to service, certificates, maintenance, retired. Filter by group: Inspections, Service status, Maintenance, Certificates, Moves and details.

## Actors

Readers (`.view`), equipment managers.

## Preconditions

- The item is visible to the reader.

## User Flow

1. `CR-07` → **Maintenance** → **Add record** → Repair, 30 December, "Hook block replaced", done by "Gulf Lifting workshop", job card photo.
2. The auditor opens **History** → sees the failed inspection, the repair, the re-inspection and the return to service in order.

## Functional Requirements

The system shall:

1. List the item's inspections across all projects, with the O-282 limits.
2. Add and void maintenance records; refuse edits and deletes, also in SQL.
3. Show one timeline with filters and paging.
4. Keep the history after assignments end and after retiring.

## Validation Rules

As the table.

## Permission Rules

Read: `.view`. Add and void: `projects.equipment.manage`. Allowed on On Hold projects.

## Database Impact

`equipment_maintenance` (kind, done_on, description, done_by, reference, project_id, voided columns); `equipment_file` (owner kind `maintenance`).

## API Requirements

- `GET /api/v1/projects/{projectId}/equipment/{id}/inspections`, `GET …/history?group=&offset=&limit=`; `GET /api/v1/equipment/{id}/history` for the company register.
- `GET`, `POST …/maintenance`, `POST …/maintenance/{recordId}/files`, `POST …/maintenance/{recordId}/void` `{ reason }`.

Files are uploaded after the record is saved, as in US-092.

## UI Requirements

- Timeline entries as sentences in the reader's language, dates in `<bdi dir="ltr">`.
- Verdict as icon and words.

## Error Handling

| Case                              | Response                      |
| --------------------------------- | ----------------------------- |
| Voiding a voided record           | `409 EQUIPMENT_RECORD_VOIDED` |
| Voiding a record used as evidence | `409 EQUIPMENT_IN_USE`        |
| Future date                       | `422 VALIDATION_FAILED`       |
| Sixth file                        | `409 EQUIPMENT_LIMIT`         |

## Notifications

None.

## Audit Requirements

`equipment.maintenance_added`, `equipment.maintenance_voided`.

## Acceptance Criteria

- The inspection history is complete across projects, and no other project's details leak through it.
- Maintenance records can't be changed or deleted by any route or in SQL.
- The history of a retired item can still be read in the company register.

## Test Scenarios

- **Positive:** inspections from two projects; maintenance with files; void; timeline order and filters; a retired item.
- **Negative:** inspection on a project the reader can't view (no number, no link, no inspector); edit and delete in SQL; void used evidence; Inspector adding a record.

## Future Improvements

Printable equipment log book (Sprint 18); maintenance plans, costs and engine hours.
