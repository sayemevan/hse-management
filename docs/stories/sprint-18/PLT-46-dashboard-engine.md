# PLT-46 — Dashboard Engine: Tiles, Counts, Charts

| Field    | Value                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 30 — Epic 15: Dashboard & Reports)                                                   |
| Priority | Must                                                                                                       |
| Status   | Approved                                                                                                   |
| Sources  | Doc 05 §5; Doc 08 §8; Doc 30; dashboards of Docs 09 – 13; T-171, T-172, T-174; O-332 – O-334, O-350, O-351 |

## Business Goal

The number on a dashboard is always the number in the list behind it.

## User Story

As a **Safety Officer**, I want to tap a number and see exactly those records, so that I trust it and can act on it.

## Description

### Sources (T-171)

A module registers a dashboard source:

| Part       | Meaning                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------- |
| `project`  | Statement returning its figures **grouped by project**, for a viewer                           |
| `personal` | Statement returning what waits for this person: counts, and the first few items with due dates |
| `series`   | Optional: figures per month for a chart                                                        |

The engine loads the reader's permissions for all projects **once**, asks each source and sends all statements in one `batch`. A source with nothing visible returns no statement; its tile isn't shown.

Each figure is a named condition (`overdue`, `to_review`, …) that the module's list filter, its `counts` and the dashboard **all call**. Today some conditions are written twice, in `counts` and in `list`; they become one.

If one source fails, the engine runs the sources separately, returns the others and names the missing one.

### Tiles

A tile has a label, a number, a tone (normal, warning, danger) and **the address of the list with the matching filter**. A zero is shown calmly, without colour. A tile without a list behind it isn't allowed.

### Charts (T-172)

| Form    | Used for                            |
| ------- | ----------------------------------- |
| Bars    | Comparing names: types, projects    |
| Columns | Months, up to 13, one or two series |

One function in `packages/shared/src/charts/` returns SVG text from numbers and labels. In Arabic, columns run from right to left. Each value is written on or beside its mark. Two series differ in pattern as well as colour. Under each chart, **Show as table** gives the same numbers.

No pie charts, gauges or 3D.

## Actors

Every signed-in company user.

## Preconditions

- Online.

## User Flow

1. The project dashboard shows "Overdue actions 7" → tap → the action list opens with **Overdue** and shows 7.

## Functional Requirements

The system shall:

1. Count with the module's own visibility condition, in SQL.
2. Give the same number on a tile, in the module's counts and as the total of the list it opens.
3. Leave out tiles the reader has no permission for, rather than showing 0.
4. Leave out voided, cancelled and deleted records, and drafts the reader can't see.
5. Compute "today", "overdue" and months in the company time zone (T-174).
6. Leave archived projects out of dashboards. Their records don't need attention.
7. Show the time of the numbers and a **Refresh** button (O-350).

## Validation Rules

None: dashboards take no input besides the project.

## Permission Rules

None of its own. US-064 names the one permission for the projects overview.

## Database Impact

No table. Indexes are added only where the speed test shows a need.

## API Requirements

None of its own; see US-064 and US-065. Answers contain `generatedAt` and `unavailable: []`.

## UI Requirements

- Tiles are links, at least 48 px high, two per row at 375 px.
- The tone is also given in words for screen readers ("7 overdue actions, needs attention").
- While loading, tiles keep their size, so nothing jumps.
- A chart has a title and a text summary for screen readers.

## Error Handling

| Case             | Shown                                                            |
| ---------------- | ---------------------------------------------------------------- |
| One source fails | "Permits couldn't be loaded." with **Try again**; the rest stays |
| All fail         | One message with **Try again**; the links stay                   |
| Offline          | "Numbers need a connection." (O-351)                             |

## Notifications

None.

## Audit Requirements

None.

## Acceptance Criteria

- The agreement test of the overview passes for all 13 roles.
- A new module appears on the dashboards by registering one source.
- With 50 projects a dashboard still uses one `batch`.

## Test Scenarios

- **Positive:** company-wide reader; reader with different roles on two projects; a day and a month boundary in the company time zone.
- **Negative:** no permission for a module; one failing source; archived project; drafts of others; more than 100 projects (D1's parameter limit).

## Future Improvements

Users choose and order their tiles; comparison with the previous period on every tile.
