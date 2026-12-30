# PLT-44 — Search Engine: Sources, Search Keys, Arabic Matching

| Field    | Value                                                                                                     |
| -------- | --------------------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 14 — Epic 13: Search)                                                               |
| Priority | Must                                                                                                      |
| Status   | Approved                                                                                                  |
| Sources  | Doc 05 §9; Doc 08 §13; Doc 09 §13; Master Rules §8 and "Search"; Q-35; T-52; T-158 – T-161; O-320 – O-324 |

## Business Goal

One search that behaves the same everywhere, in both languages, and never shows anyone more than they may see.

## User Story

As a **Safety Officer**, I want search to find a name or a number however it was typed, so that I don't have to remember where or how it was recorded.

## Description

### Sources (T-158)

`platform/search` keeps a registry. A module registers:

| Part        | Meaning                                                                                            |
| ----------- | -------------------------------------------------------------------------------------------------- |
| `type`      | One of the twelve types in the overview                                                            |
| `statement` | One prepared SQL statement for a viewer, words, a number and filters, limited to the page size + 1 |
| `toResult`  | Row → `{ type, id, reference, title, detail, status, projectId, href, updatedAt }`                 |
| `filters`   | Which of the common filters it understands (US-080)                                                |

The engine loads the reader's permissions for their projects **once**, asks each source for its statement and sends them in one `batch`. A source with no visible project returns no statement. The condition is the one its list already uses, moved to a function both call.

Large companies: project ids are never bound one by one, because D1 allows 100 parameters per query. Company-wide readers need no project condition; for others the ids go in as one JSON parameter read with `json_each`.

If one source fails, the engine runs the sources separately, returns the others and names the missing type. The error is logged without the search text.

### Matching (T-160, T-161)

1. The text is trimmed, normalised (T-52) and split into words, at most 6.
2. **Number**: `RMX-02-PTW-0014`, `PTW-0014`, `PTW-14` or `14` matches the record number exactly.
3. **Text**: every word must be somewhere in `search_key`, in any order, also inside a word.
4. Order: exact number, then titles that start with the text, then the most recently changed.

`normalizeSearchText` also turns Arabic-Indic (٠–٩) and Persian (۰–۹) digits into 0–9.

### Search keys (T-159)

| Table             | Text in `search_key`                                    |
| ----------------- | ------------------------------------------------------- |
| `project`         | Code, name, client                                      |
| `inspection`      | Template name in both languages, subject label          |
| `permit`          | Description                                             |
| `risk_assessment` | Title                                                   |
| `safety_event`    | Title                                                   |
| `toolbox_talk`    | Topic title, crew                                       |
| `emergency_drill` | Title                                                   |
| `document`        | Title, description, own number, tags, current file name |

Modules write the key in the same statement as the text. Event descriptions aren't searched, because they often name injured people.

The migration fills and refreshes keys in SQL with the same replacements. SQLite's `lower()` handles only A–Z, so other capital letters with accents are corrected when the record is next saved.

### Existing lists

Every list search moves to the shared `searchCondition(column, text)`: actions, waste, toolbox talks and topics, workforce, projects, users, permits, risk assessments, safety events, inspections and equipment. `LIKE` is no longer used for search.

## Actors

Every signed-in company user.

## Preconditions

- Migration applied.

## User Flow

1. A user types "احمد" → finds "أحمد". Types "١٤" → finds permit 14.

## Functional Requirements

The system shall:

1. Apply each module's own visibility condition inside the SQL statement, never after paging.
2. Return the same records as the module's list for the same reader.
3. Keep other modules reachable only through their `index.ts`.
4. Never write the search text to logs or the audit log (O-324).
5. Accept 2–100 characters, or a single digit.

## Validation Rules

`q`: 2–100 characters after trimming, or a number. Characters such as `%`, `_`, `'` and `\` are ordinary text.

## Permission Rules

No permission of its own. A permission removed from a role takes effect on the next search (T-32).

## Database Impact

`search_key text not null default ''` on seven tables, then filled. No index: the search reads the visible rows of the company, narrowed by the existing `company_id` and `project_id` indexes.

## API Requirements

None of its own; see US-079. Module lists keep their addresses and parameters.

## UI Requirements

None.

## Error Handling

| Case             | Response                                        |
| ---------------- | ----------------------------------------------- |
| Text too short   | `422 VALIDATION_FAILED`                         |
| One source fails | `200` with `unavailable: ["permits"]`           |
| All sources fail | `500`, "Search isn't available now. Try again." |

## Notifications

None.

## Audit Requirements

None.

## Acceptance Criteria

- "احمد", "أحمد" and "أَحْمَد" give the same results on every list and in global search.
- A 100-character Arabic text returns an answer, not an error, on every list.
- For each role and type, search and list agree.
- A new module becomes searchable by registering one source, with no change to the engine.

## Test Scenarios

- **Positive:** numbers in four forms; words in any order; both digit sets; a reader on 150 projects; company-wide reader.
- **Negative:** `%` and `_` as text; reporter-only visibility; unannounced drill; draft assessment; one failing source; another company's records.

## Future Improvements

A full-text index if the measured speed isn't enough; search inside files; "did you mean".
