# US-079 — Global Search

| Field    | Value                                                                 |
| -------- | --------------------------------------------------------------------- |
| Epic     | Epic 13 — Search (Doc 14)                                             |
| Priority | Must                                                                  |
| Status   | Approved                                                              |
| Sources  | Doc 05 §9; Master Rules §8; Q-35; T-158 – T-161; O-320 – O-322, O-324 |

## Business Goal

Anyone finds a permit, a person or a document in seconds, from wherever they are in the app.

## User Story

As a **Supervisor**, I want to type a number or a word and get to the record, so that I don't have to know which list it is in.

## Description

A **search button** is in the header of every signed-in page on a company subdomain. It opens a search panel (full-screen on a phone). On a desktop, `/` opens it too when no field is active.

- Before typing: the last 5 searches on this device, with **Clear**.
- From 2 characters, 300 ms after the last key: results **grouped by type**, up to 5 each, with **Show all** when there are more. Groups follow the order in the overview; a group with an exact number comes first.
- **An exact full number** (`RMX-02-PTW-0014`) shows that record alone on top. Enter opens it.
- Enter on anything else opens the **results page** `/search?q=…` with filters (US-080) and 25 results per page once a type is chosen.

Each result shows an icon and the type in words, reference, title, project and status. The matching part is marked. Totals aren't shown in the panel.

## Actors

Every signed-in company user.

## Preconditions

- Online. System Owners have no company search.

## User Flow

1. A gate supervisor types `ptw-14` → the permit on RMX-02 is on top → opens it.
2. An HSE Manager types "رافعة" → two assessments, one permit, a crane and a method statement.

## Functional Requirements

The system shall:

1. Search the twelve types and fields of O-320 with the engine of PLT-44.
2. Show only what the reader may open; a result never leads to "no access" unless access changed in between.
3. Include archived projects, marked "Archived" (O-321). Leave out voided, cancelled and deleted records, except by exact number, where they are marked. Deleted documents never appear.
4. Cancel an older request when the text changes, so late answers never replace newer ones.
5. Remove recent searches on sign-out.

## Validation Rules

As PLT-44.

## Permission Rules

None of its own (O-326).

## Database Impact

None beyond PLT-44.

## API Requirements

- `GET /api/v1/search?q=` → `{ groups: [{ type, items, more }], exact, unavailable }`.
- `GET /api/v1/search?q=&type=&…&offset=` → `{ items, more }`.

## UI Requirements

- The panel follows the combobox pattern: arrow keys, Enter, Escape; the number of results is announced.
- Search text keeps its own direction (`dir="auto"`); references are in `<bdi dir="ltr">`.
- Marking never relies on colour alone. When spelling differs ("احمد" / "أحمد"), the original text is marked.
- No results: "Nothing found for …" with hints: check the number, try one word, look in another project.

## Error Handling

| Case           | Shown                                                        |
| -------------- | ------------------------------------------------------------ |
| One type fails | "Permits couldn't be searched. Try again." The rest is shown |
| Offline        | "Search needs a connection."                                 |
| Session ended  | Sign in, then back to the same search                        |

## Notifications

None.

## Audit Requirements

None (O-324).

## Acceptance Criteria

- Employee name, project, permit number, inspection number, incident number and tag (Doc 05 §9) each find the right record.
- A Worker finds their own safety report and nobody else's.
- A user without `workforce.view` gets no Workforce group.
- The search works with the keyboard alone and at 375 px in both languages.

## Test Scenarios

- **Positive:** each type by number and text; Arabic spelled differently; Arabic digits; exact number of a voided event; archived project.
- **Negative:** one character; unannounced drill; restricted document; another company; fast typing with slow answers.

## Future Improvements

Searching comments and file contents; actions from the panel ("Report an event"); barcode search.
