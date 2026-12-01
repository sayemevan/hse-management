# US-048 — Request Permit

| Field    | Value                                                                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 07 — Permit Engine (Doc 14; Doc 21 "Epic 06", O-206)                                                                                               |
| Priority | Must                                                                                                                                                    |
| Status   | Approved                                                                                                                                                |
| Sources  | Product Book Doc 12 §5, §8 – §10; Doc 21 "Permit Request", "Safety Verification"; T-104, T-108 – T-110, T-112; O-211, O-212, O-221, O-224, O-225, O-231 |

## Business Goal

Every high-risk job starts as a request that says exactly what will be done, where, when, by whom and under which risk assessment, so that reviewers decide on complete information (Doc 21 "all required approvals, safety checks and supporting documents are completed before a permit becomes active").

## User Story

As a **Site Engineer**, I want to request a hot work permit for my crew in Zone B tomorrow from 08:00 to 16:00, linked to our approved JSA, with the precautions I plan and the method statement attached, so that the safety team can review and approve it before work starts.

## Description

**New permit** (register → New, holders of `.request`, project accepts records or is On Hold): pick a **template** (grouped by category; active, published) → a **Draft** is created with its number (T-109), pinned to the published version (T-104), requester = caller, person in charge = caller (changeable). Or **Copy** an earlier permit of the project (O-211): the template's current published version, description, place, person in charge, contractor, equipment, crew, field values (keys that still exist), request checks (keys that still exist) and risk assessment links that are still usable; not copied: times, approvals, later checks, files.

The **permit page** in Draft, for editors (requester, person in charge if they hold `.request`, `.manage`):

- **Header**: work description (10–2,000), **Area** (required) / Location / Work Zone, **start** and **end** (company time zone, T-112; end after start; duration ≤ template maximum, `422 PERMIT_DURATION_TOO_LONG`; start ≤ 30 days ahead; start may be in the past by at most 1 hour while Draft), person in charge (a project user with `.view`), contractor (≤ 120), equipment (≤ 500), the template's **information fields**. Saved with the permit's `version` (autosave, stale → `409 CONFLICT`).
- **Crew** (O-212): up to 30 — workforce members of the company (search by name or employee id) or a name with a company. Warnings shown per person: "Not assigned to this project on these dates", "Inactive", "Certificate expired: Rigger card".
- **Risk assessments** (O-221) — hidden when the template says "not used": pick from approved, usable revisions of the project (number, revision, title, highest residual band, review date); 0–5.
- **Request checks**: the template's Request stage — confirmations, readings, notes.
- **Attachments**: one area per template slot ("Method statement — required") plus "Other"; PDF, JPEG, PNG, WebP up to 10 MB, 20 per permit (O-225). Before submit editors can remove files they added; after submit files are permanent.
- **Nearby permits** hint (O-231).
- **Readiness panel** (T-108, stage `request`): "Area missing", "End is 14 h after start — Hot Work allows 12 h", "Fire watch name missing", "Method statement required", "Link an approved risk assessment", "Add the crew".

**Submit** → Pending (US-049); **Cancel** (reason) → Cancelled flag.

## Actors

Requesters (`.request`), persons in charge, `.manage`.

## Preconditions

- An active template with a published version; the project accepts records or is On Hold; the caller holds `.request`.

## User Flow

1. Site Engineer → Permits → **New** → Hot work → **Hot Work** → Draft RMX-02-PTW-0014.
2. Description "Welding of handrail brackets, level 3", Area "Building A", Work zone "Zone B", tomorrow 08:00–16:00.
3. Crew: three welders from the workforce list (one warning: "Not assigned to this project on these dates" — kept).
4. Links RMX-02-RA-0001 Rev 0 "Steel beam lifting" (highest residual High).
5. Request checks: fire watch "Ali Hassan"; attaches the method statement.
6. Readiness panel: "Ready to submit" → **Submit**.

## Functional Requirements

The system shall:

1. Create a Draft with a number, pinned to the template's published version; refuse retired templates or templates without a published version (`409 PERMIT_TEMPLATE_INACTIVE`).
2. Copy an earlier permit as described.
3. Validate the header, fields and times on the server against the pinned version and O-228.
4. Store crew, links, request checks and files; compute crew warnings through `WorkforceDirectory`.
5. Accept only usable approved revisions of the same project as links (`RiskAssessmentDirectory`).
6. Run request readiness on submit (T-108).

## Validation Rules

O-211, O-228: description 10–2,000; Area required; end > start; duration ≤ template maximum; start ≤ 30 days ahead; contractor ≤ 120; equipment ≤ 500; crew ≤ 30 (name 2–120, company ≤ 120); links ≤ 5; field values per kind; files per O-225.

## Permission Rules

Create, copy: `.request`. Edit Draft: requester, person in charge holding `.request`, `.manage`. Cancel: requester (Draft, Pending), `.manage`.

## Database Impact

`permit` (header columns, `field_values` JSON, `template_id`, `template_version_id`, `number`, `requester_id`, `person_in_charge_id`, `starts_at`, `ends_at`, `original_ends_at`, `area_id`, `location_id`, `work_zone_id`, `contractor`, `equipment`, `copied_from_id`, `cancelled_*`, `version`); `permit_crew`; `permit_risk_assessment`; `permit_check` (occasion `request`); `permit_file`.

## API Requirements

- `GET /api/v1/projects/{projectId}/permit-templates`.
- `POST /api/v1/projects/{projectId}/permits` `{ templateId }` or `{ copyFrom }` → the Draft.
- `PATCH …/permits/{id}` `{ version, description?, areaId?, locationId?, workZoneId?, startsAt?, endsAt?, personInChargeId?, contractor?, equipment?, fieldValues? }`.
- `PUT …/permits/{id}/crew` `{ version, crew: [{ workforceMemberId } | { name, company? }] }` → crew with warnings.
- `PUT …/permits/{id}/risk-assessments` `{ version, revisionIds }`.
- `PUT …/permits/{id}/checks/request` `{ version, answers: [{ key, answer?, reading?, note? }] }`.
- `POST …/permits/{id}/files` (multipart, `slot`), `DELETE …/files/{fileId}` (Draft only), `GET …/files/{fileId}`.
- `POST …/permits/{id}/transitions` `{ to: 'submit', version }` · `{ to: 'cancel', reason }`.

## UI Requirements

- The New sheet lists templates by category with their description; full-screen on a phone.
- Date-time pickers show the company time zone name; the duration is spelled out ("8 hours").
- Crew warnings are text with an icon, not colour alone.
- The readiness panel links each missing part to its field.

## Error Handling

| Case                                       | Response                                    |
| ------------------------------------------ | ------------------------------------------- |
| Template retired / unpublished             | `409 PERMIT_TEMPLATE_INACTIVE`              |
| Duration over the maximum                  | `422 PERMIT_DURATION_TOO_LONG` (maximum)    |
| Area missing                               | `422 PLACE_REQUIRED`                        |
| Linked revision not usable / other project | `409 PERMIT_RISK_ASSESSMENT_NOT_USABLE`     |
| Submit incomplete                          | `422 PERMIT_INCOMPLETE` (parts)             |
| Not an editor                              | `403 PERMIT_NOT_EDITOR`                     |
| Write after submit                         | `409 PERMIT_LOCKED`                         |
| Project closed / archived                  | `409 PROJECT_NOT_ACCEPTING_RECORDS`         |
| Limits                                     | `422 PERMIT_LIMIT`, `422 PERMIT_FILE_LIMIT` |

## Notifications

`permit.submitted` on submit (US-049).

## Audit Requirements

`permit.created` (template version), `.copied` (from), `.updated` (changed fields), `.crew_changed`, `.risk_assessments_changed`, `.request_checks_saved`, `.file_added`, `.file_removed`, `.submitted`, `.cancelled`.

## Acceptance Criteria

- Doc 12 §16 "Every permit belongs to one project" and "uses one template version": the permit's project and version never change.
- Doc 12 §9: a template requiring a risk assessment can't be submitted without a usable approved one.
- A Draft is visible to the requester and the Safety Officer (`.manage`) but not to a Worker.
- Copying a permit gives a new number and the template's current version.

## Test Scenarios

- **Positive:** create; edit header with autosave; crew with warnings; links; request checks; files in slots; copy; submit.
- **Negative:** retired template; duration too long; start too far ahead; no Area; unusable link (retired, review overdue, other project, Draft revision); incomplete submit; non-editor; stale version; Closed project; read-only company.

## Future Improvements

Request from a risk assessment page ("Request permit for this JSA"); recurring permits for repeated daily work; crew competence rules per template (e.g. "Confined space entrant" required).
