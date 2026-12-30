# US-080 — Advanced Filter

| Field    | Value                                                              |
| -------- | ------------------------------------------------------------------ |
| Epic     | Epic 13 — Search (Doc 14)                                          |
| Priority | Must                                                               |
| Status   | Approved                                                           |
| Sources  | Doc 05 §8, §10; Doc 08 §14; Master Rules "Advanced Filters"; T-162 |

## Business Goal

People get from hundreds of records to the ten that matter, and the list is still there when they come back.

## User Story

As an **HSE Manager**, I want to narrow results by project, date, status and person, so that I see only what I need.

## Description

### On the results page

| Filter  | Values                                                                      | Applies to                                 |
| ------- | --------------------------------------------------------------------------- | ------------------------------------------ |
| Type    | One or more of the twelve                                                   | all                                        |
| Project | One or more of the reader's projects                                        | all except Workforce and company documents |
| Status  | **Open** or **Finished**; the module's own statuses when one type is chosen | types with a status                        |
| Date    | From – to, company time zone                                                | the record's main date, listed below       |
| Person  | A user: owner, inspector, reporter, requester, conductor, uploader          | types with such a person                   |

Main date: inspection date (or planned), event time, permit start, action due date, talk date, waste date, drill date, assessment approval, document's current version. A filter that a type doesn't understand **removes that type** from the results, and the page says so: "Workforce isn't shown: it has no date."

"Open" and "Finished" are defined once per type in `packages/shared`.

### On the lists

The same **Filters** panel on the eleven main lists: actions, inspections, safety events, permits, risk assessments, toolbox talks, equipment, waste records, documents, workforce and projects. It holds the filters each list already has, plus these missing ones from Doc 05 §10 and Doc 08 §14:

| List             | Added                             |
| ---------------- | --------------------------------- |
| Safety events    | Date range, reporter              |
| Permits          | Date range (today: one day)       |
| Risk assessments | Approval date range               |
| Projects         | Client, start and completion date |

Filters are kept in the address (T-162), so Back, refresh and a sent link keep them. Within a session, returning to a list brings back its last filters. Active filters show as chips that can be removed one by one, with **Clear all**.

## Actors

Every signed-in company user.

## Preconditions

- Access to the list.

## User Flow

1. Search "fire" → Type: Inspections, Project: RMX-02, last month → 4 results.
2. Opens one, goes Back: the same 4 results.

## Functional Requirements

The system shall:

1. Apply filters in SQL before paging.
2. Ignore an unknown or invalid value in the address and say which filter was dropped; the list still opens.
3. Offer only values the reader may see (projects, people).
4. Allow the results page without text when a type is chosen.
5. Keep links from notifications and overview cards working, with their existing parameters.

## Validation Rules

"From" isn't after "To". At most 20 projects at once.

## Permission Rules

As each list.

## Database Impact

None.

## API Requirements

- `GET /search?q=&type=&project=&state=&status=&from=&to=&person=`.
- New parameters on the four lists above.

## UI Requirements

- On a phone the panel is full-screen with **Show results** and the number of active filters on the button.
- Chips name the filter and value: "Project: RMX-02".

## Error Handling

As the lists.

## Notifications

None.

## Audit Requirements

None.

## Acceptance Criteria

- On each of the eleven lists, filters survive opening a record and going back.
- A link with filters, sent to a colleague, opens the same filters with the colleague's own results.
- Every existing link into a filtered list gives the same result as before.

## Test Scenarios

- **Positive:** combined filters; time zone at midnight; types removed with a reason; session memory per list.
- **Negative:** invalid status in the address; a project the reader can't see; "from" after "to".

## Future Improvements

"Not" and "or" conditions; choosing columns; export of a filtered list (Sprint 18).
