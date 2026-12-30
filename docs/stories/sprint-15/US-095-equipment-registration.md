# US-095 — Equipment Registration

| Field    | Value                                                                                                                                     |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 10 — Equipment Inspection (Doc 25 "Equipment Registration"; numbered per O-263)                                                      |
| Priority | Must                                                                                                                                      |
| Status   | Approved                                                                                                                                  |
| Sources  | Doc 25 "Equipment Register", "Equipment Categories", rules 1 and 2; Master Rules "Master Data"; T-128, T-135; O-264 – O-268, O-280, O-283 |

## Business Goal

The company knows what equipment it has, where each item is, and what each item needs.

## User Story

As a **Safety Officer**, I want to register a machine when it arrives on my project, so that it is inspected from its first day.

## Description

### Categories (O-264)

`equipment.settings.manage` holders manage up to 50 categories: name (English and Arabic, 2–80, at least one), **default schedules** (0–3: template, interval, notice) and **required certificate types** (0–5). Defaults are copied when an item is registered; later changes don't alter existing items. Seeded once per company, Arabic names supplied in the seed for PO review:

| Category                         | Default schedule                                                       | Required certificate    |
| -------------------------------- | ---------------------------------------------------------------------- | ----------------------- |
| Mobile cranes                    | Mobile plant daily check, 1 day; Lifting equipment inspection, 1 month | Third-party inspection  |
| Tower cranes                     | Lifting equipment inspection, 1 month                                  | Third-party inspection  |
| Lifting accessories              | Lifting equipment inspection, 3 months                                 | Third-party inspection  |
| Forklifts and telehandlers       | Mobile plant daily check, 1 day                                        | Third-party inspection  |
| Earthmoving equipment            | Mobile plant daily check, 1 day                                        | —                       |
| Mobile elevating work platforms  | Mobile plant daily check, 1 day                                        | Third-party inspection  |
| Vehicles                         | Mobile plant daily check, 1 day                                        | Registration, Insurance |
| Portable power tools             | Portable power tool inspection, 3 months                               | —                       |
| Generators and electrical        | —                                                                      | —                       |
| Compressors and pressure vessels | —                                                                      | Third-party inspection  |
| Welding and cutting equipment    | —                                                                      | —                       |
| Fire extinguishers               | Fire extinguisher inspection, 1 month                                  | —                       |
| Gas detectors                    | —                                                                      | Calibration             |
| Other                            | —                                                                      | —                       |

### Register an item (O-265, O-266)

**Add equipment** on the project tab (`projects.equipment.manage`):

| Field                       | Rule                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------ |
| Asset code                  | Required, 1–30, letters, digits and `- / . _`; unique in the company, ignoring case  |
| Name                        | Required, 2–120                                                                      |
| Category                    | Required, active                                                                     |
| Manufacturer, model, serial | Optional, 80 each; a serial already registered gives a warning with the asset code   |
| Year                        | Optional, 1950 to next year                                                          |
| Capacity                    | Optional, 60 ("50 t at 3 m")                                                         |
| Ownership                   | Owned (default), Rented, Subcontractor's; the last two need the owner's name (2–120) |
| Description                 | Optional, 1,000                                                                      |
| On this project from        | Today by default; up to 30 days back                                                 |
| Place                       | Optional Area / Location / Work Zone                                                 |

The schedules proposed by the category are shown in the form with their first due dates and can be removed or changed before saving (US-097). Photos (up to 5) are added afterwards on the equipment page.

### Assign to projects (T-135, O-267)

- **Existing item**: enter its exact asset code → its name and category are shown → **Add to this project**. An exact code is needed so that a project can't browse the whole company's register.
- **End assignment**: last day today or up to 30 days back.
- **Change place** on the current assignment.
- `equipment.manage` holders do the same for any project from the company register.

### Company register and retiring (O-283)

`<slug>/equipment`, for `equipment.manage`: all items with current projects, availability and warnings; filters category, state, project, "Not on a project", "Show retired". **Retire** with a reason ends the assignments. Retired items are read-only until reactivated.

## Actors

Category managers, project equipment managers, company equipment managers.

## Preconditions

- The project accepts records.

## User Flow

1. RMX-02 → Equipment → **Add equipment** → New → `CR-07`, "Mobile crane 50 t", Mobile cranes, Rented from "Gulf Lifting".
2. The form shows two proposed schedules → keeps both → **Save**. The page opens with "Certificate missing: Third-party inspection".
3. Two months later RMX-05 → **Add equipment** → Existing → `CR-07` → **Add to this project**.

## Functional Requirements

The system shall:

1. Seed and manage categories in both languages; retire them, never delete.
2. Register an item with its first assignment and proposed schedules in one unit of work.
3. Keep asset codes unique in the company, also for retired items.
4. Allow several projects at once, and refuse overlapping periods on the same project.
5. Edit details with a version check and record old and new values.
6. Retire and reactivate with a reason; keep all history.

## Validation Rules

As the tables. Category in use can't be deleted. Limits: 50 categories, 5,000 items, 5 photos.

## Permission Rules

Categories: `equipment.settings.manage`. Project register: `projects.equipment.manage`. Company register, retire and reactivate: `equipment.manage`.

## Database Impact

`equipment_category`, `equipment`, `equipment_assignment`, `equipment_file` (owner kind `equipment`), `equipment_schedule` rows from the defaults.

## API Requirements

- `/api/v1/equipment-settings/categories…`; `GET /api/v1/equipment`, `GET …/equipment/{id}`; `POST /api/v1/equipment/{id}/retire`, `…/reactivate`.
- `POST /api/v1/projects/{projectId}/equipment`, `POST …/equipment/assign` `{ code, fromOn, place? }`, `PATCH …/equipment/{id}`, `PATCH …/assignment`, `POST …/end-assignment` `{ toOn }`, `POST …/files`.

## UI Requirements

- The Add sheet has two choices, New and Existing; full-screen on a phone.
- Codes and serial numbers in `<bdi dir="ltr">`. The code field turns off autocorrect.

## Error Handling

| Case                                   | Response                            |
| -------------------------------------- | ----------------------------------- |
| Asset code taken                       | `409 EQUIPMENT_CODE_TAKEN`          |
| Assigning by a code that doesn't exist | `404`                               |
| Already on this project in that period | `409 EQUIPMENT_ALREADY_ASSIGNED`    |
| Retired item changed or assigned       | `409 EQUIPMENT_RETIRED`             |
| Retire with an open inspection         | `409 EQUIPMENT_IN_USE`              |
| Retired category                       | `409 EQUIPMENT_CATEGORY_INACTIVE`   |
| Over a limit                           | `409 EQUIPMENT_LIMIT`               |
| Project On Hold or closed              | `409 PROJECT_NOT_ACCEPTING_RECORDS` |

## Notifications

None.

## Audit Requirements

`equipment_category.created`, `.updated`, `.retired`, `.reactivated`; `equipment.registered`, `.updated`, `.assigned`, `.assignment_changed`, `.assignment_ended`, `.retired`, `.reactivated`, `.file_added`, `.file_removed`.

## Acceptance Criteria

- Doc 25 rule 1: every item has one company; the same asset code can exist in two companies.
- Doc 25 rule 2: an item can be on two projects at once and shows on both.
- Registering with defaults creates the item, its assignment and its schedules, or nothing.
- Categories are company-configurable master data in both languages.

## Test Scenarios

- **Positive:** seed once; register with and without defaults; second project; end and assign again; retire and reactivate; serial warning.
- **Negative:** code taken with different case; overlap on one project; retired item; retire during an open inspection; Supervisor registering; company register without `equipment.manage`; On Hold project; read-only company.

## Future Improvements

Spreadsheet import; QR labels; transfer requests between projects; quantity records for small items.
