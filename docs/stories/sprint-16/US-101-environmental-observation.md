# US-101 — Environmental Observation

| Field    | Value                                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Epic     | Epic 12 — Environmental Management (Doc 27, numbered per O-285)                                                                            |
| Priority | Must                                                                                                                                       |
| Status   | Approved                                                                                                                                   |
| Sources  | Doc 27 "Environmental Observation", "User Flow", rules 1, 3, 4; Doc 11 (engine); US-040, US-043, US-046; T-140; O-163, O-167, O-287, O-288 |

## Business Goal

Small environmental problems are reported as easily as unsafe conditions, before they become incidents.

## User Story

As a **Worker**, I want to report something that harms the environment with a photo, even offline, so that somebody deals with it.

## Description

**Environmental Observation** is a safety event type of the hazard family. The whole Doc 27 flow comes from the Sprint 11 engine:

| Doc 27 step        | In the app                                                            |
| ------------------ | --------------------------------------------------------------------- |
| Report Observation | **Report** → Hazard → Environmental Observation (US-040), offline too |
| Upload Evidence    | Photos in the report                                                  |
| Assess Impact      | Review: severity and risk rating (US-043)                             |
| Assign Action      | Actions or an investigation from the review                           |
| Verify Completion  | Action verification, then the event's Verification status             |
| Close Record       | Closure with a summary to the reporter (US-046)                       |

Differences from a hazard report:

- The category **Environmental** is selected when it is active; the reporter can add others.
- The help text gives environmental examples: waste mixed or burnt, dust, a leaking drum, a blocked drain, damage to trees.
- Severity guidance for environmental types: Low — local, cleaned up at once; Medium — limited, needs clean-up; High — serious or reaches outside the site; Critical — major or lasting harm.
- The event carries `environment_kind = general` and appears on the Environment tab (US-105).

It can be reported from the Report screen and from the Environment tab (**Report observation**, with the type chosen).

## Actors

Everyone with `projects.safety_events.report`; reviewers.

## Preconditions

- PLT-41 seeded the type. Offline: the settings pack is on the device.

## User Flow

1. A worker sees cement washed into the ground → **Report** → **Environmental Observation** → title, description, photo, Medium → **Send**.
2. The Safety Officer reviews, confirms Medium, rates the risk and raises the action "Set up a washout pit".
3. The action is verified → the event is closed; the worker reads what was done under **My reports**.

## Functional Requirements

The system shall:

1. Offer the type in the report screen, online and offline, with its help and severity guidance in both languages.
2. Preselect the Environmental category if active.
3. Apply every Sprint 11 rule unchanged (review, investigation by severity, closure, visibility).
4. Show the event on the Safety events tab and the Environment tab.

## Validation Rules

As US-040.

## Permission Rules

As Sprint 11 (O-168). Reporters see their own reports; the Environment tab follows `projects.safety_events.view`.

## Database Impact

None beyond PLT-41.

## API Requirements

- ⚡ `POST /api/v1/projects/{projectId}/safety-events` (exists).

## UI Requirements

- The type's button has a leaf icon and its name.
- From the Environment tab the form opens with the type selected and no extra step.

## Error Handling

As US-040.

## Notifications

As O-175.

## Audit Requirements

As US-040 (`safety_event.reported` and the rest).

## Acceptance Criteria

- Doc 27 rule 1: the observation belongs to one project.
- Doc 27 rule 3: an action raised at review is linked to the event and listed under Environmental actions.
- Doc 27 rule 4: the record can't be deleted.
- An observation made offline arrives with its photos and gets an `EVT` number.

## Test Scenarios

- **Positive:** report online and offline; category preselected; category deactivated; full flow to Closed; type changed to Spill at review (US-102).
- **Negative:** Auditor reports; High severity closed without an investigation; read-only company.

## Future Improvements

Aspects (soil, water, air, noise, waste, ecology) as a list for dashboards; positive observations.
