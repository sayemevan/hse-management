# Sprint 16 — Environmental & Emergency Management

**Status: DONE — accepted by the Product Owner on 2026-12-30 (D-79).** Approved by the Product Owner on 2026-12-30 (D-77), including technical decisions T-140 to T-151 and the proposed answers to open points O-285 to O-306 (D-78). O-285 answers **Q-28** for these two modules (the last open part), O-303 answers **Q-31** for their files. The sprint is the **first consumer of `EquipmentDirectory`** (O-284) and adds two source modules to the Sprint 8 action engine.

## Goal

"Environmental protection should be managed with the same level of discipline as workplace safety" (Doc 27). "Preparation saves lives" (Doc 28).

**Environmental management** (Doc 27 flow: Report Observation → Assess Impact → Upload Evidence → Assign Action → Verify Completion → Close Record). Most of this flow already exists in the safety event engine, so it is extended, not copied:

- report an **environmental observation**, also offline (US-101);
- report a **spill** with what was released, how much and where it went; a significant one always needs an investigation (US-102);
- keep **waste records**: what left the site, how much, with whom and where to (US-103);
- run **environmental inspections** with ready templates (US-104);
- follow every **environmental action** and record in one place (US-105).

**Emergency management** (Doc 28 flow: Create Emergency Plan → Schedule Drill → Record Attendance → Document Results → Assign Improvements → Close Drill):

- the project's **emergency contacts**, readable without a signal (US-106);
- an approved, versioned **emergency response plan** (US-107);
- the **emergency equipment** of a project, on the Sprint 15 register (US-108);
- **fire, evacuation and other drills** with participants, results and improvements (US-109);
- a **response log** for real emergencies (US-110).

## Scope

| ID     | Title                                                                            | Type             | Spec                                          |
| ------ | -------------------------------------------------------------------------------- | ---------------- | --------------------------------------------- |
| PLT-41 | Environmental foundations: event marking, action topic, `environment` module     | Platform enabler | [PLT-41](PLT-41-environmental-foundations.md) |
| PLT-42 | Emergency module: model, visibility, offline pack, daily job, history protection | Platform enabler | [PLT-42](PLT-42-emergency-module.md)          |
| US-101 | Environmental observation (offline)                                              | User story       | [US-101](US-101-environmental-observation.md) |
| US-102 | Spill report (structured details, significant spills, offline)                   | User story       | [US-102](US-102-spill-report.md)              |
| US-103 | Waste record (types, removal, disposal proof)                                    | User story       | [US-103](US-103-waste-record.md)              |
| US-104 | Environmental inspection (starter templates, one view)                           | User story       | [US-104](US-104-environmental-inspection.md)  |
| US-105 | Environmental actions and the Environment tab                                    | User story       | [US-105](US-105-environmental-actions.md)     |
| US-106 | Emergency contact list (offline reading)                                         | User story       | [US-106](US-106-emergency-contacts.md)        |
| US-107 | Emergency response plan (revisions, approval, review date)                       | User story       | [US-107](US-107-emergency-response-plan.md)   |
| US-108 | Emergency equipment (on the equipment register)                                  | User story       | [US-108](US-108-emergency-equipment.md)       |
| US-109 | Emergency drills (schedule, participants, results, improvements, close)          | User story       | [US-109](US-109-emergency-drills.md)          |
| US-110 | Incident response log                                                            | User story       | [US-110](US-110-incident-response-log.md)     |

**Ten user stories and two enablers**: the top of the Doc 14 size range (5–10). The two halves don't depend on each other, so the build can stop cleanly between them (O-286).

**Out of scope:**

- Carbon tracking, air quality sensors, water monitoring, ESG reporting (Doc 27 "Out of scope").
- Mass SMS alerts, live emergency tracking, GPS evacuation monitoring (Doc 28 "Out of scope"). **The app is not an alarm**: it never replaces the site siren or an emergency call.
- **Environmental Reports** and **Emergency Reports** (Docs 27, 28 features): exports, PDF and trends belong to Sprint 18 (Q-33, Q-34). This sprint gives registers with filters and counts, and pages that print from the browser.
- Waste on site (containers, storage time), waste cost, and a register of licensed waste contractors (O-291).
- Filing notices with authorities. The app records that someone was told, it doesn't tell them.
- Offline drills, waste records and response logs (O-302).
- Checking permits, licences or limits against environmental law. The company sets its own rules (O-290, O-293).
- Email, SMS or push: in-app only (O-61).

**Known gaps in the workspace:** `packages/config-eslint` and `scripts/check-web-i18n.mjs` are still missing, as in Sprints 11 – 15. This sprint doesn't restore them unless the PO asks.

## Decisions applied

D-02 (14 roles), D-09 (users and workforce), D-11 and D-20 (hazard reports offline, conflicts), D-12 (approvals), D-14 and D-21 (Arabic and English), D-18 and D-30 (read-only mode), D-28 (storage). O-45 (company-wide roles), O-50 (`acceptsRecords`), O-53 (archived projects), O-61 (in-app only), O-118 (7-day offline window), O-159 (mandatory investigation), O-163 (all reports work offline), O-181 (records on On Hold projects), O-237 – O-239 (attendance), O-275 (warn, don't block). T-35 (module boundaries), T-39 (`PlaceUsage`), T-41, T-49, T-57, T-60, T-84 – T-93 (safety event engine), T-95 (revisions are rows), T-124 and T-136 (undeletable history), T-129 (inspection subjects), T-137 (reminder keys and notices in one batch). See [PO_DECISIONS.md](../../architecture/PO_DECISIONS.md).

The four Doc 27 rules and the four Doc 28 rules are acceptance criteria.

### Reused from Sprints 7 – 15

| Earlier piece                                                         | Used here as                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------ |
| Safety event engine: report, review, investigation, closure, offline  | Environmental observations and spills (US-101, US-102) |
| `investigationRequired` (O-159)                                       | Extended for significant spills (T-142)                |
| `TemplateService.seedTemplates`, category `environmental` (Sprint 10) | Environmental inspection templates (US-104)            |
| Equipment register, inspections, schedules, holds (Sprint 15)         | The whole emergency equipment register (US-108)        |
| `WorkforceDirectory.crewOn`, attendance register (Sprint 14)          | Drill participants (US-109)                            |
| Revisions as rows, second-person approval (Sprint 12)                 | Emergency response plan (US-107)                       |
| `registerActionSource` (T-57)                                         | Sources `environment` and `emergency`                  |
| Project packs in the device store (T-72)                              | Contacts and plan readable offline (T-149)             |

## Technical decisions (approved, D-77)

| ID    | Decision                                                                                                                                                                                                                                                                                            | Why                                                                                                                                                     |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T-140 | **Observations and spills are safety events.** No second report, investigation or closure flow. `safety_event_type` and `safety_event` gain `environment_kind` (`general`, `spill` or null). The event keeps a copy, set when it is reported and again when the reviewer changes the type.          | Doc 27 lists the Safety Event Engine as a dependency; T-84 "one model for every type". A copy on the event keeps filters simple and past events stable. |
| T-141 | **Spill details are a 1:1 child table** `safety_event_spill`, owned by the safety event module, sent inside the report. The report form requires them. The server **accepts a report without them** and marks it "Spill details missing"; the review can't be finished until they are filled in.    | A report written offline by an older copy of the app must never be refused and lost (the Sprint 15 lesson on refused syncs).                            |
| T-142 | **`investigationRequired` takes a third input**, `significantSpill`, from one shared function `isSignificantSpill(details)`. Used on the phone, at review and at closure.                                                                                                                           | Doc 27 rule 2 must hold even when the severity is set low or the type's rule is "optional".                                                             |
| T-143 | **Actions get an optional `topic`** (`environment` in this sprint), a snapshot. A source returns it from `describe`; follow-up actions inherit it. A migration sets it on existing actions of environmental events and inspections.                                                                 | US-105 needs every environmental action across three sources. Collecting source ids per page would break D1's variable limit and paging.                |
| T-144 | A new **`environment` module** (API `apps/api/src/modules/environment/`, web `apps/web/src/modules/environment/`, contracts `packages/shared/src/environment/`). Tables `waste_type`, `waste_record`, `waste_record_file`. It reads events, inspections and actions only through their directories. | Master Rules "Module Independence". Only waste is new data.                                                                                             |
| T-145 | A new **`emergency` module** (same three places). Tables in PLT-42. Other modules see it only through `index.ts`.                                                                                                                                                                                   | Different users, rules and rhythm from environmental work.                                                                                              |
| T-146 | **Emergency equipment is equipment.** `equipment_category` gains `emergency` (yes/no). The emergency page lists project items of those categories through `EquipmentDirectory`. No second register, schedule or inspection.                                                                         | Doc 28 rule 3 (traceable inspections) is already met by Sprint 15. Answers what O-284 left open.                                                        |
| T-147 | **Plan revisions are rows** (`emergency_plan`): Rev 0, 1, 2 … with one open revision at a time. Approved revisions never change (trigger); approving one supersedes the earlier one in the same batch. Content is saved whole with its `version`.                                                   | The T-95 and T-99 patterns: "which plan was in force on the day of the fire?" must have an answer.                                                      |
| T-148 | **Drill and response workflows are data** in `packages/shared`. Drill: Planned → Held → Closed, with a Cancelled flag. Response: Open → Closed. Numbers `{project code}-DRL-{0001}` and `{project code}-ERL-{0001}`; waste records `{project code}-WST-{0001}` (T-60 counters).                     | The same pattern as every other workflow and number.                                                                                                    |
| T-149 | **A read-only project pack `project-emergency`** (contacts, assembly points and the approved plan; ETag). It is refreshed with the project pack on every device whose user may view it. No writes offline. The plan's attached files are not in the pack.                                           | An emergency number is needed most where the signal is worst. Text is small, files are not.                                                             |
| T-150 | **History can't be deleted.** Triggers refuse `DELETE` on waste records, submitted and approved plans, drills, participants of closed drills, responses and log entries, and every change to closed drills and responses. **Log entries are append-only**: a mistake is corrected by a new entry.   | Doc 27 rule 4, Doc 28 rule 4; the T-124 and T-136 patterns.                                                                                             |
| T-151 | A daily job **`emergency.due`** after `equipment.due`: drills due, planned and overdue, plan reviews. One digest per person and project; reminder keys and notices in one batch. One access function per module: `wasteAccess` and `emergencyAccess`.                                               | T-137 and T-93.                                                                                                                                         |

## Open points (accepted, D-78)

| ID    | Question                                                                        | Proposed answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O-285 | **Q-28** for these modules: Doc 27 lists five un-numbered stories, Doc 28 none. | **US-101 – US-105** for Doc 27's five titles, in order. **US-106 – US-110** from Doc 28's feature list: contacts, plan, equipment, drills (fire and evacuation in one story) and response log. Later new stories continue from US-111. This closes Q-28 for all modules.                                                                                                                                                                                                                                                                                             |
| O-286 | Is it too big for one sprint?                                                   | **Keep one sprint**, as planned. Ten stories are allowed (Doc 14), and three of them (US-101, US-104, US-108) mostly reuse existing engines. If the PO prefers two deliveries, build PLT-41 and US-101 – US-105 first, then the emergency half.                                                                                                                                                                                                                                                                                                                      |
| O-287 | Which event types are added?                                                    | Two seeded types: **Environmental Observation** (family hazard, investigation by severity, risk rating required) and **Spill** (family incident, by severity, rating optional). The existing **Environmental Event** stays for other environmental incidents (dust, noise, discharge). They are added once to companies that already use safety events; skipped when the name is taken or 50 types exist. Admins can set the environmental kind on their own types.                                                                                                  |
| O-288 | What does an observation record beyond a hazard report?                         | **Nothing new is required**; the reporter's form stays short. The category "Environmental" is chosen for them. Aspects (soil, water, air, noise, waste, ecology) are covered by the description in Phase 1.                                                                                                                                                                                                                                                                                                                                                          |
| O-289 | Spill details?                                                                  | **Substance** (Diesel / fuel, Oil / lubricant, Hydraulic fluid, Paint / solvent, Chemical, Concrete washout, Sewage, Other + name), **estimated quantity** in litres or kilograms, or "Not known"; **where it went** (one or more: Hard surface, Soil, Drain, Water body, Outside the site); **contained** (Yes, Partly, No); **clean-up done** (text) and **recovered quantity**, optional.                                                                                                                                                                         |
| O-290 | Which environmental incidents are **significant** (Doc 27 rule 2)?              | Any environmental event with confirmed severity **High or Critical** (O-159, exists), and any **spill that reached a drain, a water body or the outside of the site**, whatever its severity. **No quantity limit**, because limits differ by substance and law. **PO to confirm.**                                                                                                                                                                                                                                                                                  |
| O-291 | What is a waste record?                                                         | **One load of waste that left the site**: date, waste type, quantity and unit (kg, t, m³, L, containers), **collector**, vehicle plate, **destination**, **treatment** (Reuse, Recycling, Treatment, Incineration, Landfill, Other), document number, note, files. Not covered: waste stored on site, costs.                                                                                                                                                                                                                                                         |
| O-292 | Waste types?                                                                    | Company list in English and Arabic, up to 50, each marked **hazardous** or not. **Twelve seeded**, listed in US-103 for PO review.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| O-293 | Hazardous waste rules?                                                          | Collector, destination and document number are **required** for hazardous waste. Without a **disposal proof** file the record shows **"Proof of disposal missing"**: counted and filterable, never blocked. The app doesn't check licences. **PO to confirm** that this fits the companies' legal duties; the specs state no legal requirement.                                                                                                                                                                                                                      |
| O-294 | Can a waste record be changed?                                                  | For **7 days** by its author or `.manage`, audited with old and new values. After that only files can be added. A mistake is **voided** with a reason.                                                                                                                                                                                                                                                                                                                                                                                                               |
| O-295 | Environmental inspection templates?                                             | **Three published templates** in English and Arabic: Site environmental inspection, Fuel and chemical storage inspection, Waste storage area inspection. Items in US-104 for PO review. Added once per company, like O-271.                                                                                                                                                                                                                                                                                                                                          |
| O-296 | Who are the emergency contacts?                                                 | Per project, up to **30**, in two groups: **Site emergency team** (project user, workforce member or a name, with a role such as Incident controller, Fire warden, First aider) and **External services** (Civil defence, Ambulance, Police, Hospital, Utility, Environmental authority, Other). Name and phone required. **No numbers are seeded**: a wrong emergency number is worse than an empty list, so the page shows "Add your emergency numbers" until an external contact exists. Workers' family contacts (US-029) stay private and are never shown here. |
| O-297 | What does the plan contain?                                                     | **Scope** text; **alarm** (how it sounds and who raises it); 1–10 **assembly points** (name, optional place and map position); **nearest hospital**; 1–15 **scenarios**, each with 1–20 steps and who does them; up to 10 **files**; a **review date**. Eight scenario outlines can be added with one tap (US-107). One plan per project.                                                                                                                                                                                                                            |
| O-298 | Who approves the plan?                                                          | `projects.emergency.approve`, and **not its author or last editor** (Doc 07 §10). A company-wide role may approve their own only if nobody else can, recorded as "Self-approved" (O-192). Review date 1–24 months ahead, default **12**. An overdue plan stays in force with a warning.                                                                                                                                                                                                                                                                              |
| O-299 | Which emergency equipment categories?                                           | The existing **Fire extinguishers** plus six seeded: First-aid kits, AEDs (defibrillators), Fire hose reels and blankets, Spill kits, Eyewash stations and showers, Alarms and emergency lighting. Two new templates: First-aid kit check and Spill kit check. Gas detectors are not marked. Companies can mark any category.                                                                                                                                                                                                                                        |
| O-300 | Drill rules?                                                                    | Types **Fire, Evacuation, Medical, Spill, Rescue, Other**. Up to **500 named participants** and **20 headcount rows** ("Night shift, Al-Bina: 40 people"). **At least one named participant** is needed to close (Doc 28 rule 2). Each is Took part, Missing at roll call or Excused. **Closing needs every improvement to have an action or a reason for none**; the actions themselves may still be open. **PO to confirm.**                                                                                                                                       |
| O-301 | How often must drills happen?                                                   | The plan sets an interval for **fire** and **evacuation** drills: 1–24 months, default **6**. The next date counts from the last closed drill of that type, or from the plan's first approval. It reminds, never blocks.                                                                                                                                                                                                                                                                                                                                             |
| O-302 | Offline?                                                                        | **Reporting** observations and spills works offline (O-163). **Contacts and the approved plan** can be read offline (T-149). Everything else is online only, as toolbox talks are (O-247).                                                                                                                                                                                                                                                                                                                                                                           |
| O-303 | **Q-31** for these files?                                                       | Categories `waste_file` and `emergency_file`: **PDF, JPEG, PNG or WebP, up to 10 MB**; 10 per waste record and plan revision, 20 per drill and response. Served only through module routes (T-49), counted against storage (D-28). Spill photos follow O-162.                                                                                                                                                                                                                                                                                                        |
| O-304 | New permissions and defaults?                                                   | See the table below. Observations, spills, inspections and equipment keep their existing permissions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| O-305 | Who is told, and when?                                                          | Spill reported: as O-175. **Significant spill**: also HSE Directors and HSE Managers, at once. Response started: `.manage` holders of the project, HSE Directors and HSE Managers, at once. Drill planned: the coordinator and observers. Drill or response closed: the people named in US-109 and US-110. Daily digest to `.manage`: drill due in 14 days or overdue, planned drill not recorded, plan review due in 30 days or overdue. Plan submitted: approvers; plan approved: everyone on the project with an account.                                         |
| O-306 | Who sees a response log?                                                        | Everyone with `projects.emergency.view` **except Workers and Clients**, who see contacts, plan and drills only (`projects.emergency.responses.view`). The form says not to write names of injured people; those belong in the linked safety event (T-92).                                                                                                                                                                                                                                                                                                            |

## Proposed default permissions

New permission modules `environment` and `emergency` for company rows; project rows in module `projects`. ✓ = granted by default; all rows are company-editable (T-30). Roles as in the [Sprint 15 overview](../sprint-15/00_SPRINT_15_OVERVIEW.md#proposed-default-permissions).

| Permission                                                              | Scope   | CA  | HD  | HM  | PM  | SO  | SE  | SV  | FM  | IN  | WK  | CL  | CO  | AU  |
| ----------------------------------------------------------------------- | ------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `environment.settings.manage` (waste types)                             | company | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   |
| `projects.waste.view`                                                   | project | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | —   | ✓   | ✓   | ✓   |
| `projects.waste.record`                                                 | project | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   |
| `projects.waste.manage` (edit others' records, void)                    | project | ✓   | ✓   | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   |
| `projects.emergency.view` (contacts, approved plan, equipment, drills)  | project | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| `projects.emergency.responses.view`                                     | project | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | —   | —   | ✓   | ✓   |
| `projects.emergency.record` (run drills, start and write response logs) | project | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   |
| `projects.emergency.manage` (contacts, plan, schedule and close)        | project | ✓   | ✓   | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   |
| `projects.emergency.approve` (approve the plan)                         | project | ✓   | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | —   |

PM holds `.manage` and `.approve` so T-46 doesn't stop Project Managers adding Safety Officers (D-54). Seeded in a migration with `sort_order` following the array order (see `0009`).

## Data model introduced

| Table                         | Purpose                                                                             | Spec   |
| ----------------------------- | ----------------------------------------------------------------------------------- | ------ |
| `safety_event_spill`          | 1:1 spill details of a safety event                                                 | US-102 |
| `waste_type`                  | Company list (English, Arabic), hazardous flag, active / retired, seed key          | US-103 |
| `waste_record`                | One load that left the site, number, voided flag, `version`                         | US-103 |
| `waste_record_file`           | Files of a record: transport document, disposal proof, photo, other                 | US-103 |
| `emergency_contact`           | Project contact: group, role, name, phones, position, removed flag                  | US-106 |
| `emergency_plan`              | One row per plan revision: status, content (JSON), review date, intervals, approval | US-107 |
| `emergency_drill`             | Type, scenario, planned and held times, results, status, coordinator, `version`     | US-109 |
| `emergency_drill_participant` | Named person or headcount row, and roll-call result                                 | US-109 |
| `emergency_improvement`       | Improvement from a drill or response: text, action or reason for none               | US-109 |
| `emergency_response`          | A real emergency: type, times, people counted, linked safety event, outcome, status | US-110 |
| `emergency_response_entry`    | Append-only log entry: time, kind, text, by                                         | US-110 |
| `emergency_file`              | Link from a file to a plan, a drill or a response                                   | PLT-42 |

Plus: `environment_kind` on `safety_event_type` and `safety_event`; `topic` on `action` with an index; `emergency` on `equipment_category`; nine permissions and their default rows; counters `waste`, `drill`, `response`; the T-150 triggers; `PlaceUsage` for waste, plans, drills and responses; action sources `environment` and `emergency`; the `project-emergency` pack; the `emergency.due` job; seeds.

## API introduced

All under `/api/v1`, standard envelope, company subdomain. ⚡ = offline-capable.

| Method & path                                                                                                                              | Permission (scope)                                          | Story                  |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ---------------------- |
| ⚡ `POST`, `PATCH /projects/{projectId}/safety-events…` with `spill` — existing routes extended                                            | `projects.safety_events.report`                             | US-101, US-102         |
| `GET /projects/{projectId}/safety-events?environment=` · `GET …/actions?topic=` · `GET …/inspections?category=` — existing routes extended | existing                                                    | PLT-41, US-104, US-105 |
| `GET /projects/{projectId}/environment/overview`                                                                                           | any of the parts the reader may view                        | US-105                 |
| `GET`, `POST /environment-settings/waste-types`, `PATCH …/{id}`, `POST …/{id}/retire`, `…/reactivate`                                      | `environment.settings.manage`                               | US-103                 |
| `GET`, `POST /projects/{projectId}/waste-records`; `GET`, `PATCH …/{id}`; `POST …/{id}/void`, `…/actions`                                  | `.view` / `.record` / `.manage` / `projects.actions.create` | US-103                 |
| `POST …/waste-records/{id}/files`, `GET`, `DELETE …/files/{fileId}`                                                                        | `.record` / `.view`                                         | US-103                 |
| `GET /projects/{projectId}/emergency` (overview and counts); `GET …/emergency/offline-pack` (ETag)                                         | `projects.emergency.view`                                   | PLT-42                 |
| `GET`, `POST …/emergency/contacts`; `PATCH`, `DELETE …/contacts/{id}`; `PUT …/contacts/order`                                              | `.view` / `.manage`                                         | US-106                 |
| `GET`, `POST …/emergency/plan`; `GET`, `PUT …/plan/{revisionId}`; `POST …/plan/{revisionId}/transitions`                                   | `.view` / `.manage` / `.approve`                            | US-107                 |
| `GET …/emergency/equipment`                                                                                                                | `.view` and `projects.equipment.view`                       | US-108                 |
| `GET`, `POST …/emergency/drills`; `GET`, `PATCH …/drills/{id}`; `POST …/drills/{id}/transitions`                                           | `.view` / `.manage` / `.record`                             | US-109                 |
| `POST`, `PATCH`, `DELETE …/drills/{id}/participants…`                                                                                      | `.record`                                                   | US-109                 |
| `GET`, `POST …/emergency/responses`; `GET`, `PATCH …/responses/{id}`; `POST …/responses/{id}/entries`, `…/transitions`                     | `.responses.view` / `.record` / `.manage`                   | US-110                 |
| `POST`, `PATCH …/{drills or responses}/{id}/improvements…`, `POST …/improvements/{improvementId}/actions`                                  | `.record` / `projects.actions.create`                       | US-109, US-110         |
| `POST …/{plan, drills or responses}/{id}/files`, `GET`, `DELETE …/files/{fileId}`                                                          | as the record                                               | PLT-42                 |

New error codes: `SPILL_DETAILS_REQUIRED`, `WASTE_TYPE_INACTIVE`, `WASTE_RECORD_LOCKED`, `WASTE_RECORD_VOIDED`, `EMERGENCY_CONTACT_LIMIT`, `EMERGENCY_PLAN_OPEN`, `EMERGENCY_PLAN_INCOMPLETE` (with the parts), `EMERGENCY_PLAN_LOCKED`, `EMERGENCY_SELF_APPROVAL`, `DRILL_TRANSITION_NOT_ALLOWED`, `DRILL_INCOMPLETE` (with the parts), `DRILL_LOCKED`, `DRILL_PARTICIPANT_LIMIT`, `RESPONSE_INCOMPLETE` (with the parts), `RESPONSE_CLOSED`. Reused: `CONFLICT`, `SAFETY_EVENT_INVESTIGATION_REQUIRED`, `PROJECT_NOT_ACCEPTING_RECORDS`, `PROJECT_ARCHIVED`, `VALIDATION_FAILED`. Read-only mode (T-24): every new write is **blocked** and listed in `test/lifecycle.test.ts`; contacts and plans stay readable.

## Screens introduced

| Screen                                                                              | Where                                       | Story          |
| ----------------------------------------------------------------------------------- | ------------------------------------------- | -------------- |
| Project **Environment** tab: counts, open events, actions, inspections, waste       | `<slug>/projects/{code}/environment`        | US-105         |
| **Report** screen: Environmental Observation, and Spill with its details            | existing report screen (offline)            | US-101, US-102 |
| **Waste records**: list, form, page                                                 | `…/environment/waste`, `…/waste/{id}`       | US-103         |
| **Waste types** settings                                                            | `<slug>/settings/environment`               | US-103         |
| Project **Emergency** tab: call list, assembly points, plan, next drills, equipment | `<slug>/projects/{code}/emergency`          | PLT-42, US-106 |
| **Emergency plan**: read, edit, submit, approve, earlier revisions                  | `…/emergency/plan`                          | US-107         |
| **Emergency equipment** list                                                        | `…/emergency/equipment`                     | US-108         |
| **Drills**: register and drill page with roll call                                  | `…/emergency/drills`, `…/drills/{id}`       | US-109         |
| **Response logs**: register and log page                                            | `…/emergency/responses`, `…/responses/{id}` | US-110         |
| **Emergency (offline)**: contacts, assembly points and plan from the device         | `<slug>/emergency`                          | US-106, US-107 |

On a phone the Emergency tab starts with **large call buttons** and the assembly points. Phone numbers, codes and dates are in `<bdi dir="ltr">`. No status is shown by colour alone.

## Definition of Done

- Every acceptance criterion in the twelve specs passes, with the eight **Doc 27 and Doc 28** rules as integration tests.
- **Regression**: every Sprint 8, 10, 11 and 15 test passes unchanged; an event without `spill` and an action without `topic` behave as before.
- **Spill tests**: significant at each place and severity; type rule "optional" still needs an investigation; a report without details is accepted offline and can't be reviewed until completed.
- **Migration tests**: kinds and topics set on existing events and actions; new types, categories and templates added once to companies that already have data, and skipped on a taken name.
- **Plan tests**: author can't approve; approving supersedes in one batch; approved content refused in SQL; pack changes with each approval.
- **Drill and response tests**: close refused with each missing part; next due date from the last closed drill; log entries can't be changed or deleted, by route or in SQL.
- **Job tests**: each notice sent once; keys and notices in one batch; archived projects skipped.
- Matrix test extended with the nine permissions; read-only route review lists every new write; job list includes `emergency.due`.
- Browser check in **Arabic and English at 375 px** and at desktop width, demo company: report a diesel spill that reached a drain, offline, then sync → investigation required, HSE Manager told; record a load of used oil without proof → "Proof of disposal missing", then add it; run a fuel storage inspection and see its action on the Environment tab; add contacts; write the plan and approve it as a second person; read contacts and plan **with the server stopped** (production build); schedule a fire drill, load the crew, record one person missing, add an improvement with an action, close; start a response log, add entries, close it.
- `npm run check` passes; migrations apply to a fresh local D1 and on top of the Sprint 15 data.
- `03_DATABASE.md`, `04_API.md` and the READMEs of the new and changed modules are updated.

## Implementation notes

### Refinements made during implementation (for acceptance)

| Item                                        | Approved text                             | As built                                                                                                              | Why                                                                    |
| ------------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Seeds added once (O-287, O-295)             | Added once per company                    | A small platform table `seed_mark` remembers which seeds a company got and which were skipped                         | A retired or renamed seed must not come back.                          |
| Classifying a spill without details (T-141) | The review can't be finished              | Type and severity can be saved; closing, assigning and raising an action are refused                                  | The reviewer can correct a wrong type before asking for the details.   |
| Reporting a spill (US-102)                  | `safety_event.spill_updated` in the audit | A first report has one entry, `safety_event.reported`, with the spill in it; `spill_updated` is for later changes     | Found in the browser check: each report was two lines on the timeline. |
| Drill crew lookup (US-109)                  | Not described                             | `GET …/drills/{id}/crew` for the people who run the drill, 403 for everyone else, also for a hidden unannounced drill | A list of workforce members needs its own check.                       |
| Coordinator and observers (US-109)          | `.record` or `.manage`                    | Only `.manage` changes them                                                                                           | They decide who may run the drill.                                     |
| Planned drill not recorded (T-151)          | Part of the due reminders                 | Also sent when the project has no approved plan                                                                       | The drill was planned either way.                                      |
| End of a response (US-110)                  | After the start                           | The same minute is allowed                                                                                            | The form has minutes only; a short response was refused.               |

### Added beyond the specs

- Routes that the API table above doesn't list: `POST …/plan/{revisionId}/confirm` and `POST …/contacts/copy` (both described in US-107 and US-106), `GET …/contacts/people` for the picker, and `GET …/options` for waste records and drills.
- More error codes: `WASTE_TYPE_LIMIT`, `WASTE_TYPE_IN_USE`, `WASTE_FILE_LIMIT`, `EMERGENCY_FILE_LIMIT`, `EMERGENCY_IMPROVEMENT_LIMIT`, `RESPONSE_ENTRY_LIMIT`.
- The project tabs scroll the open tab into view (there are fifteen now).
- The app header and project tabs are hidden when any page is printed.
- The offline page links to the emergency information.

### Known gaps

- **Lint was not run** (`packages/config-eslint` is still missing) and `scripts/check-web-i18n.mjs` doesn't exist; key parity, message syntax and the keys used by the new screens were checked with a script.
- **History per record** of plans, drills and responses is written, but no page shows it.
- **Not checked in the browser** (covered by integration tests): approval of the plan by a second person (the check used self-approval), a planned drill, a second plan revision, copying contacts, the environmental inspection templates and their actions, uploading a disposal proof or any other new file, voiding a waste record, editing waste types, reviewing a spill, notification texts, and the read-only company.
- **For PO review**: the eight scenario outlines, the Arabic wording of the seeds, and the Arabic texts of the new screens.
- **Local demo data added by the check** on RMX-02: three contacts, plan revision 0, drill RMX-02-DRL-0001, action RMX-02-ACT-0005, response log RMX-02-ERL-0001, waste record RMX-02-WST-0001, events RMX-02-EVT-0002 and 0003, and equipment `FE-01`. The demo administrator's language is English.

### Verification

- API **444 tests** in 34 files, web **63 tests**, all passing. Type checks pass for the API, the web app, the service worker and shared; both production builds succeed.
- Migrations `0028` and `0029` applied to the local D1 on top of the Sprint 15 data, and to a fresh database in every test run.
- Found and fixed in the browser check, with tests: the drill list and the Emergency tab showed 0 people for every drill, and the waste list and its "Disposal proof missing" count ignored an added proof (both a column name in a subquery).
- Browser (demo company, Company Administrator). **Production build with both servers stopped**: contacts and plan at `/emergency`, the offline page with its link, and a spill reported at severity Low that reached soil and a drain; back online it synced and needs an investigation. **English, 375 px and desktop**: contacts, plan from draft to approved and its print view, a drill with crew, roll call, improvement, action and closing, a response log with a failed entry sent again without a duplicate, a correction and closing with a linked spill, hazardous waste without proof, emergency equipment with a place. **Arabic at 375 px**: Emergency tab, offline information, drills, equipment, timeline and waste types.
