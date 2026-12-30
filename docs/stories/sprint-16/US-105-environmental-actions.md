# US-105 — Environmental Actions and the Environment Tab

| Field    | Value                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 12 — Environmental Management (Doc 27, numbered per O-285)                                         |
| Priority | Must                                                                                                    |
| Status   | Approved                                                                                                |
| Sources  | Doc 27 "Environmental Action Tracking", rule 3; Doc 13 (action engine); T-57, T-65, T-143, T-144; O-285 |

## Business Goal

One look shows whether the project's environmental problems are being dealt with.

## User Story

As an **HSE Manager**, I want all environmental actions of a project together, wherever they came from, so that none is forgotten.

## Description

### Environmental actions

There is one action engine (Doc 13). An environmental action is an action with the topic `environment` (T-143), raised from:

- an environmental observation, event or spill (through its recommendation);
- a finding of an environmental inspection;
- a waste record.

Progress, evidence, verification and reminders are unchanged. The project's **Actions** tab gets an **Environmental** filter and the action page an "Environmental" chip. An action created by hand can be marked environmental with a checkbox when it is created; the topic can't be changed later.

### Environment tab

Shown when the reader may view at least one of its parts. Each part appears only with its own permission:

| Part            | Shows                                                                                  | Needs                          |
| --------------- | -------------------------------------------------------------------------------------- | ------------------------------ |
| **Counts**      | Open events · Significant spills open · Actions open · Actions overdue · Proof missing | as each part                   |
| **Events**      | Open environmental events, most severe first (5, then "Show all")                      | `projects.safety_events.view`  |
| **Actions**     | Open environmental actions, overdue first (5, then "Show all")                         | the engine's visibility (T-65) |
| **Inspections** | US-104                                                                                 | `projects.inspections.view`    |
| **Waste**       | Last 5 records, and this month's totals per unit                                       | `projects.waste.view`          |

Buttons at the top: **Report observation**, **Report spill**, **Record waste**, each shown with its permission. Each count opens the matching list with its filter.

## Actors

HSE managers, project managers, safety officers, action owners, clients and auditors (readers).

## Preconditions

- PLT-41; at least one viewable part.

## User Flow

1. The HSE Manager opens RMX-02 → **Environment** → "Events 3 · Significant spills 1 · Actions 5 · Overdue 2 · Proof missing 1".
2. Taps **Overdue 2** → two actions, from a spill and a storage inspection → writes a comment to the owner of the older one.

## Functional Requirements

The system shall:

1. List every environmental action the reader may view, from all sources.
2. Work out the counts with the same rules as the lists they open.
3. Leave out parts the reader may not view, including their counts.
4. Load the overview in one request.
5. Keep the topic of an action for its whole life.

## Validation Rules

`topic` accepts only `environment`.

## Permission Rules

No new permission. The overview route answers `403` when the reader may view none of the parts.

## Database Impact

`action.topic` (PLT-41).

## API Requirements

- `GET /api/v1/projects/{projectId}/environment/overview` → parts, each null when not allowed.
- `GET …/actions?topic=environment` (extended); `POST …/actions` accepts `topic`.

## UI Requirements

- One column on a phone: buttons, counts as chips, then the parts.
- Empty state: "No environmental records yet", with the buttons the reader may use.
- Counts have words, not only icons or colours.

## Error Handling

| Case                   | Response                                                                    |
| ---------------------- | --------------------------------------------------------------------------- |
| No viewable part       | `403`                                                                       |
| One part fails to load | The whole request fails and the page offers Retry; no part is shown as zero |

## Notifications

As the action engine.

## Audit Requirements

The topic is part of the existing `action.created` entry.

## Acceptance Criteria

- Doc 27 rule 3: actions from an event, an inspection and a waste record are linked to their source and listed together.
- Every count equals the length of the list it opens, for a manager and for a Foreman.
- A reader without `projects.waste.view` sees no waste, no proof count and no totals.

## Test Scenarios

- **Positive:** the three sources; a manual action; a follow-up action; counts per role; month totals.
- **Negative:** reader with no parts; an action of a hidden event isn't listed; another company's project.

## Future Improvements

Trends and exports (Sprint 18); a company-wide environmental view.
