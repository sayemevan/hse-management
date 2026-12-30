# PLT-41 — Environmental Foundations: Event Marking, Action Topic, Environment Module

| Field    | Value                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------ |
| Epic     | Platform enabler (Doc 27 — Epic 12: Environmental Management)                                                      |
| Priority | Must                                                                                                               |
| Status   | Approved                                                                                                           |
| Sources  | Doc 27 (all); Master Rules "Module Independence"; T-57, T-84, T-85, T-89; T-140, T-143, T-144; O-285, O-287, O-304 |

## Business Goal

Environmental work is found in one place without a second set of reports, investigations or actions to learn.

## User Story

As an **HSE Manager**, I want events, inspections and actions that concern the environment to be marked as such, so that I can follow them together.

## Description

### Marking events (T-140)

`environment_kind` on the event type:

| Kind      | Meaning                             | Seeded types                                                |
| --------- | ----------------------------------- | ----------------------------------------------------------- |
| (none)    | Not environmental                   | All others                                                  |
| `general` | Environmental, ordinary report form | **Environmental Event** (exists), Environmental Observation |
| `spill`   | Environmental, with spill details   | **Spill**                                                   |

- Shown on the type's settings form as "Environmental: No / Yes / Yes, a spill". Only incident-family types can be a spill.
- The event copies the kind when it is reported. If the reviewer changes the type, the event takes the new type's kind; spill details stay in the record.
- Changing the kind of a type affects events reported afterwards, like its other rules (T-85).

### Adding the types to existing companies (O-287)

`ensureSeeded` stops when a company has any type, so new types need their own step: a migration sets the kind of the existing `environmental` type and its events. The settings service then adds the two new types once, using their unique seed keys. A type is skipped when its English or Arabic name is taken or 50 types exist; a skip is recorded so it isn't tried on every read. The offline settings pack changes with the new list version.

### Topic on actions (T-143)

`action.topic`: null or `environment`. The source's `describe` may return it:

| Source               | Topic is `environment` when                              |
| -------------------- | -------------------------------------------------------- |
| `safety_event`       | the event has an `environment_kind`                      |
| `inspection`         | the template's category has the seed key `environmental` |
| `environment`        | always (waste records)                                   |
| `action` (follow-up) | the closed action had it                                 |

Set once when the action is raised. The migration fills it for existing actions with the same rules. The action page shows an "Environmental" chip; `GET …/actions?topic=environment` filters.

### The `environment` module (T-144)

Owns waste types and waste records (US-103) and the Environment tab's overview (US-105). It uses `SafetyEventDirectory`, `InspectionDirectory` and `ActionDirectory`, each extended with counts for one project; none of them imports `environment`.

## Actors

HSE managers, company administrators (types), every module that raises actions.

## Preconditions

- Sprints 8, 10 and 11 modules; permissions seeded.

## User Flow

1. After the update, an administrator opens **Event types** → Environmental Observation and Spill are listed.
2. The company's own type "Oil leak" is edited → Environmental: "Yes, a spill". Later reports of it ask for spill details.

## Functional Requirements

The system shall:

1. Store a kind on types and a copy on events.
2. Add the two types once to every company, new or existing, without changing its own types.
3. Return `topic` from sources and store it on the action.
4. Filter events by `environment=true|general|spill` and actions by `topic`.
5. Fill kinds and topics for existing data in a migration.

## Validation Rules

`spill` only for the incident family (`422 VALIDATION_FAILED`). A type's kind can be changed at any time.

## Permission Rules

Types: `safety_events.settings.manage` (exists). Lists follow each module's own visibility: a filter never shows a record the reader couldn't open.

## Database Impact

`safety_event_type.environment_kind`, `safety_event.environment_kind`, index (`project_id`, `environment_kind`, `status`); `action.topic`, index (`project_id`, `topic`, `status`). Tables of the module in US-103.

## API Requirements

- `GET /api/v1/projects/{projectId}/safety-events?environment=`; `GET …/actions?topic=environment`.
- Event type requests and responses gain `environmentKind`; event responses too.

## UI Requirements

- The chip is text ("Environmental"), not only a leaf icon or a colour.
- The type settings form explains what "a spill" adds to the report.

## Error Handling

| Case                                  | Response                |
| ------------------------------------- | ----------------------- |
| `spill` on a hazard or near-miss type | `422 VALIDATION_FAILED` |
| Unknown `topic` filter                | `422 VALIDATION_FAILED` |

## Notifications

None.

## Audit Requirements

`safety_event_type.seeded` for the added types; kind changes in the existing type update entry.

## Acceptance Criteria

- Doc 27 rule 1: every environmental record belongs to one project.
- A company with its own type named "Spill" keeps it unchanged and gets no second one.
- An action raised from a spill, an environmental inspection finding and a waste record all appear under `topic=environment`; one from a scaffold inspection doesn't.
- Existing safety event and action tests pass unchanged.

## Test Scenarios

- **Positive:** new company; existing company; taken name; reclassified event changes kind; follow-up inherits the topic; migration on existing rows.
- **Negative:** spill on a hazard type; 50 types; another company's data; read-only company.

## Future Improvements

More topics (for example fire safety); environmental aspects as a list; environmental permits and limits.
