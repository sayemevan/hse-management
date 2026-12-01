# US-047 — Create Permit Template

| Field    | Value                                                                                                            |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 07 — Permit Engine (Doc 14; Doc 21 "Epic 06", O-206)                                                        |
| Priority | Must                                                                                                             |
| Status   | Approved                                                                                                         |
| Sources  | Product Book Doc 12 §3, §4, §7, §8, §12, §18; Doc 21 "Permit Templates"; T-76, T-104; O-209, O-210, O-213, O-232 |

## Business Goal

Companies run many kinds of high-risk work under different rules. Permit types must be configured, not coded (Doc 12 §3 "Organizations may create custom permit types without changing application code"), and changing a template must never change a permit already requested (Doc 12 §4).

## User Story

As an **HSE Manager**, I want to define a permit template — its information, the checks before, during and after the work, the documents it needs, who approves it and how long it may run — and publish it as a version, so that every permit of that type follows the same controlled process.

## Description

**Templates list** (`<slug>/settings/permits`): name, category, status (Active / Retired), published version and date, "Draft changes" chip, number of permits using it. Actions: **New**, **Duplicate**, **Retire**, **Reactivate**.

**Template editor** (works on the template's **draft version**):

- **General**: name (English and Arabic, 3–80; unique per company in each language), description (optional, up to 500 each), **category** (O-210), **risk assessment** `required` / `optional` / `not used`.
- **Information fields** (0–15): label (English and Arabic), kind (short text, long text, number + unit, date-time, yes/no, choice with 2–10 options), required, help text. Reorder by drag or Move up / down.
- **Checklists** for three stages — **Request**, **Activation**, **Closure**: sections (≤ 6 per stage, title in both languages) with items (≤ 40 per stage): **confirmation** ("must be Yes" default on, "N/A allowed" default off), **reading** (unit, optional minimum and maximum, decimals 0–2), **note** (required or optional); each item can be marked **Re-check on extension and resume** (Activation stage only).
- **Attachment slots** (0–10): name (both languages), required or optional.
- **Approval steps** (1–5, in order): name (both languages, e.g. "Safety review"), **eligible roles** (one or more of the project roles plus HSE Director and Company Administrator).
- **Validity**: maximum duration (1–168 h, default 12), maximum extensions (0–5, default 1), expiring-soon notice (15–240 min, default 60).
- **Preview**: the request form, the activation sheet and the printed permit as a requester will see them, in either language.

**Publish**: the content is validated (`422 PERMIT_TEMPLATE_INVALID` with the parts: at least one step, every step with a role, readings with min ≤ max, choice fields with options, names in both languages); the draft becomes **published version n**, the previous published version becomes **superseded**; new permits use version n; existing permits keep theirs (T-104). A change note (optional, up to 500) is shown in the versions list.

**Editing a published template** opens (or continues) its single **draft**; stable `key`s are kept for unchanged items, so reports can compare answers across versions. Discard draft is allowed.

**Retire**: the template disappears from the New permit sheet; existing permits continue. **Reactivate** brings it back. Templates are never deleted once used; an unused template without a published version can be deleted.

**Seeded templates** (O-210), created on first use of the permit settings or the New permit sheet, published as version 1, Active:

| Template                    | Category               | Risk assessment | Request checks (examples)                                       | Activation checks (examples)                                                                                                                                  | Closure checks                                                              | Slots                                              |
| --------------------------- | ---------------------- | --------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------- |
| Hot Work                    | Hot work               | Required        | Type of hot work; fire watch named                              | Combustibles removed or covered within 11 m; extinguisher at hand; fire watch present; LEL reading ≤ 10 % (re-check); hot work screens in place               | Fire watch kept 30 min after work; area inspected, no smouldering           | Method statement (optional)                        |
| Work at Height              | Work at height         | Required        | Access method (scaffold / MEWP / ladder / rope); max height (m) | Scaffold tag green / MEWP inspected; harness and lanyard inspected; exclusion zone below; rescue plan briefed; wind speed reading ≤ 38 km/h (re-check)        | Tools and materials removed from height; access secured                     | Rescue plan (required)                             |
| Confined Space Entry        | Confined space         | Required        | Space name; entry method; attendant named                       | Isolations in place; ventilation running; O₂ 19.5–23.5 %, LEL ≤ 10 %, H₂S ≤ 10 ppm, CO ≤ 25 ppm (all re-check); attendant at entry; rescue equipment at entry | All entrants out and counted; space closed or barricaded                    | Rescue plan (required), Gas test record (optional) |
| Excavation                  | Excavation             | Required        | Depth (m); underground services survey done                     | Services marked; shoring / battering in place; edge barriers; safe access within 7.5 m; spoil ≥ 1 m from edge                                                 | Excavation backfilled or barricaded and lit                                 | Services drawing (required)                        |
| Electrical Isolation (LOTO) | Electrical / isolation | Required        | Equipment and voltage; isolation points                         | Isolated at listed points; locks and tags applied; zero-energy test done; voltage reading ≤ 0 V                                                               | Locks removed by the people who applied them; equipment re-energised safely | Isolation diagram (optional)                       |
| Lifting Operation           | Lifting                | Required        | Load weight (t); crane type; lift category                      | Lift plan briefed; crane and lifting gear certificates valid; outriggers on pads; exclusion zone set; wind speed ≤ 38 km/h (re-check)                         | Lifting gear stored; exclusion zone removed                                 | Lift plan (required)                               |

All seeded templates: fields "Work method summary" (long text, optional); steps **1 Safety review** (Safety Officer, HSE Manager) and **2 Approval** (Project Manager, HSE Manager); 12 h maximum, 1 extension, 60 min notice. The full item list in both languages is part of the seed file and reviewed with this spec.

## Actors

Holders of `permits.settings.manage` (CA, HD, HM by default).

## Preconditions

- The company exists; for publishing, the content is valid.

## User Flow

1. HSE Manager → Settings → **Permit templates** → the six seeded templates.
2. Opens **Hot Work** → Edit → adds an Activation item "Hot work area photographed" (confirmation) → Preview → **Publish** (version 2, note "Added photo check").
3. RMX-02-PTW-0014, requested on version 1, still shows version 1 checks; new permits use version 2.
4. **Duplicate** "Work at Height" → "Roof Work" → changes the steps → Publish.

## Functional Requirements

The system shall:

1. Store templates and versions (T-104) with content validated by one shared Zod schema used by the editor and the server.
2. Keep one draft per template; publishing supersedes the previous published version; published versions are immutable (trigger).
3. Keep stable keys for fields, items, slots and steps across versions.
4. Seed the six templates once per company, in English and Arabic.
5. Offer duplicate, retire, reactivate; refuse deleting a used template.
6. Show requesters only active templates with a published version.

## Validation Rules

Name 3–80 per language, unique per company and language; description ≤ 500; fields ≤ 15; per stage ≤ 6 sections and ≤ 40 items; item text 3–300; reading min ≤ max; choice 2–10 options, each 1–80; slots ≤ 10; steps 1–5, each with ≥ 1 role; maximum duration 1–168 h; extensions 0–5; notice 15–240 min; ≤ 50 templates per company.

## Permission Rules

`permits.settings.manage` for every write and the editor. Requesters (`.request` on any project) read active published versions.

## Database Impact

`permit_template` (`company_id`, `key`, `category`, `status`, `published_version_id`, `created_*`, `updated_*`, `version`); `permit_template_version` (`template_id`, `version_no`, `state`, `content` JSON, `change_note`, `published_at/by`). Trigger refusing updates of published and superseded versions.

## API Requirements

- `GET /api/v1/permit-settings/templates`, `POST …/templates` (`{ name, category, riskAssessment }` → template with an empty draft), `PATCH …/templates/{id}` (name, description, category — category only before first publish).
- `GET`, `PUT …/templates/{id}/draft` (`{ content, version }`), `DELETE …/templates/{id}/draft` (discard).
- `POST …/templates/{id}/publish` (`{ changeNote? }`), `POST …/duplicate`, `…/retire`, `…/reactivate`.
- `GET …/templates/{id}/versions`, `GET …/templates/{id}/versions/{versionId}`.
- `GET /api/v1/projects/{projectId}/permit-templates` (requesters).

## UI Requirements

- Phone: the editor is a list of cards per part (General, Fields, Request, Activation, Closure, Slots, Steps, Validity); each item edits in a full-screen sheet; reorder with Move up / Move down buttons (no drag-only control).
- Both language fields side by side from 768 px; stacked on a phone; missing translation marked with words ("Arabic missing").
- Published versions show "Version 2 · published 2 Dec 2026 by …" and are view-only.

## Error Handling

| Case                         | Response                              |
| ---------------------------- | ------------------------------------- |
| Content invalid on publish   | `422 PERMIT_TEMPLATE_INVALID` (parts) |
| Write to a published version | `409 PERMIT_TEMPLATE_VERSION_LOCKED`  |
| Name taken                   | `409 LIST_ITEM_NAME_TAKEN`            |
| Stale draft                  | `409 CONFLICT`                        |
| Over 50 templates            | `422 PERMIT_LIMIT`                    |
| Delete a used template       | `409 PERMIT_TEMPLATE_IN_USE`          |

## Notifications

None.

## Audit Requirements

`permit_template.created`, `.updated`, `.draft_saved` (summary of changes), `.published` (version, change note), `.duplicated`, `.retired`, `.reactivated`, `.draft_discarded`.

## Acceptance Criteria

- Doc 12 §4: a permit keeps the template version it was requested on after a new version is published.
- Doc 12 §3: a company creates a new permit type without code changes and requests a permit with it.
- A template without an approval step or with a step without roles can't be published.
- A retired template is not offered to requesters; its permits continue.

## Test Scenarios

- **Positive:** seeds once; create, edit draft, preview, publish v1 and v2; duplicate; retire and reactivate; keys stable across versions; requester list.
- **Negative:** invalid content; edit published version (route and SQL); duplicate name in either language; over limits; delete a used template; non-holder of the permission.

## Future Improvements

Conditional items (show if a field has a value); per-template numbering prefixes; template library shared across companies; approval steps chosen by rules (e.g. extra step for night work).
