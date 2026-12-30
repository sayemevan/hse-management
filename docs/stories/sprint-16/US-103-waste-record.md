# US-103 — Waste Record

| Field    | Value                                                                                                                        |
| -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 12 — Environmental Management (Doc 27, numbered per O-285)                                                              |
| Priority | Must                                                                                                                         |
| Status   | Approved                                                                                                                     |
| Sources  | Doc 27 "Waste Management", "Waste Record", rules 1, 3, 4; T-39, T-49, T-60, T-144, T-148, T-150; O-291 – O-294, O-303, O-304 |

## Business Goal

For every load of waste that left the site, the company can show what it was, who took it and where it ended up.

## User Story

As a **Site Engineer**, I want to record each waste collection with its document in a minute, so that nothing leaves the site without a trace.

## Description

### Waste types (O-292)

**Settings → Environment**, holders of `environment.settings.manage`: name (English and Arabic, 2–80, at least one), **hazardous** yes or no, usual unit, order, active or retired. Up to 50. The hazardous flag of a type in use can't be changed (retire it and add another), and each record keeps its own copy. Seeded on first use, for PO review:

| English                          | Arabic                        | Hazardous | Unit |
| -------------------------------- | ----------------------------- | --------- | ---- |
| Concrete and masonry             | خرسانة ومخلفات بناء           | No        | m³   |
| Excavated soil                   | تربة حفر                      | No        | m³   |
| Steel and metal                  | حديد ومعادن                   | No        | t    |
| Wood                             | أخشاب                         | No        | m³   |
| Plastic and packaging            | بلاستيك ومواد تغليف           | No        | kg   |
| Paper and cardboard              | ورق وكرتون                    | No        | kg   |
| General waste                    | نفايات عامة                   | No        | m³   |
| Used oil and lubricants          | زيوت ومواد تشحيم مستعملة      | Yes       | L    |
| Paint, solvents and chemicals    | دهانات ومذيبات ومواد كيميائية | Yes       | L    |
| Batteries and electrical waste   | بطاريات ومخلفات كهربائية      | Yes       | kg   |
| Contaminated soil and absorbents | تربة ومواد ماصة ملوثة         | Yes       | kg   |
| Sewage and wastewater            | مياه صرف صحي                  | No        | m³   |

### The record (O-291)

| Field           | Rule                                                                            |
| --------------- | ------------------------------------------------------------------------------- |
| Collected on    | Required; today by default, up to 90 days back, not in the future               |
| Waste type      | Required, active                                                                |
| Quantity, unit  | Required, above 0 up to 1,000,000, up to 3 decimals; kg, t, m³, L or containers |
| Collector       | Company name, 2–120; required when hazardous                                    |
| Vehicle plate   | Optional, 20                                                                    |
| Destination     | 2–200; required when hazardous                                                  |
| Treatment       | Required: Reuse, Recycling, Treatment, Incineration, Landfill, Other            |
| Document number | 1–60; required when hazardous                                                   |
| Place           | Optional Area / Location / Work Zone                                            |
| Note            | Optional, 1,000                                                                 |
| Files           | Up to 10: Transport document, Disposal proof, Photo, Other                      |

Collector and destination suggest the names used before on the project. Number `{project code}-WST-{0001}`.

### Proof of disposal (O-293)

A hazardous record without a **Disposal proof** file shows **"Proof of disposal missing"**. It is a label, a count and a filter; it never blocks.

### Changing a record (O-294)

- **7 days** from creation: the author or `.manage` can edit.
- Afterwards: only files can be added, by `.record` holders. A file can be removed by the person who added it within 7 days.
- **Void** (`.manage`, reason 5–500): the record stays with its number, hidden by default and left out of totals.

### List and totals

Filters: date range, type, hazardous, treatment, proof missing, voided; search by number, collector, destination and document. Totals of the filtered records **per unit** ("12.4 t · 86 m³ · 400 L"); units are never converted or added together.

### Actions

`projects.actions.create` holders can raise an action from a record (source `environment`, "RMX-02-WST-0008 · Used oil and lubricants", topic `environment`).

## Actors

Recorders, waste managers, administrators (types), clients and auditors (readers).

## Preconditions

- The project accepts records or is On Hold.

## User Flow

1. A truck collects used oil. The Site Engineer: **Environment → Waste → New record** → Used oil, 400 L, collector, plate, destination, document number, photo of the document → **Save** → RMX-02-WST-0008, "Proof of disposal missing".
2. Two weeks later the certificate arrives → **Add file** → Disposal proof → the label goes.

## Functional Requirements

The system shall:

1. Number records per project and never delete them.
2. Require the extra fields for hazardous types, on the page and the server.
3. Show, count and filter records without proof.
4. Enforce the 7-day edit window on the server.
5. Keep a copy of the type's names and hazardous flag on the record.
6. Give totals per unit for the current filter, voided records left out.

## Validation Rules

As the tables. Dates in the company time zone. Files per O-303.

## Permission Rules

`projects.waste.view`, `.record`, `.manage`; types `environment.settings.manage`. Workers have no access by default.

## Database Impact

`waste_type`, `waste_record` (with type copies, `version`, voided columns), `waste_record_file` (kind). Counter `waste` (`WST`). Unique (`project_id`, `number`). Indexes (`project_id`, `collected_on`), (`project_id`, `hazardous`). Triggers: no `DELETE` on `waste_record`; no change to a voided record. File category `waste_file`.

## API Requirements

- `GET /api/v1/projects/{projectId}/waste-records?from=&to=&type=&hazardous=&treatment=&proof=missing&voided=&search=&offset=&limit=` → items, counts, totals.
- `POST`, `GET`, `PATCH`, `POST …/void`, `…/files`, `…/actions` as in the overview.

## UI Requirements

- One-column form; the hazardous fields appear when the type is hazardous, with "Hazardous" in words.
- Cards: number, date, type, quantity, collector, and the proof label with an icon.
- Numbers, plates and document numbers in `<bdi dir="ltr">`.

## Error Handling

| Case                         | Response                  |
| ---------------------------- | ------------------------- |
| Retired type                 | `409 WASTE_TYPE_INACTIVE` |
| Edit after 7 days            | `409 WASTE_RECORD_LOCKED` |
| Any write on a voided record | `409 WASTE_RECORD_VOIDED` |
| Stale version                | `409 CONFLICT`            |
| Project closed or archived   | existing project errors   |

## Notifications

None. Missing proofs are a filter and a count on the Environment tab.

## Audit Requirements

`waste_record.created`, `.updated` (old and new), `.file_added`, `.file_removed`, `.voided`, `.action_raised`; `waste_type.created`, `.updated`, `.retired`, `.reactivated`.

## Acceptance Criteria

- Doc 27 rules 1 and 4: a record belongs to one project and can't be deleted, by route or in SQL.
- A hazardous record without collector, destination or document number is refused.
- Totals never mix units and leave out voided records.
- A record can't be edited on day 8, but a disposal proof can still be added.

## Test Scenarios

- **Positive:** both kinds; proof added later; edit within 7 days; void; totals and filters; retired type still shown on old records; action.
- **Negative:** future date; retired type; edit on day 8; Foreman edits another's record; Worker views; delete in SQL; storage full; read-only company.

## Future Improvements

Waste on site and storage times; collectors as a list with licences and expiry; recycling rate on the dashboard (Sprint 18).
