# PLT-47 — Audit Log Page

| Field    | Value                                                                             |
| -------- | --------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Epic 14 — Administration; follows PLT-01)                       |
| Priority | Must                                                                              |
| Status   | Done (accepted 2026-12-31)                                                        |
| Sources  | Doc 01 §12, Doc 07 §16; Master Rules §9; PLT-01; T-5, T-181, T-182; O-368 – O-372 |

## Business Goal

An auditor asks "who approved this, and when?" and gets the answer in a minute, without a developer.

## User Story

As an **Auditor**, I want to search who did what and when, so that I can check that the rules were followed.

As a **System Owner**, I want to see security and subscription entries of all companies, so that I can answer their questions.

## Description

The audit log has been written since Sprint 1. This is the page to read it. Nothing about writing changes.

It isn't the timeline: the timeline tells the story of a project to its team. The audit log also holds sign-ins, failed attempts, downloads and changes of settings.

### Two pages

| Page                     | Shows                                                                   | Reader                |
| ------------------------ | ----------------------------------------------------------------------- | --------------------- |
| **Settings → Audit log** | Entries of this company                                                 | `audit.view`          |
| **Platform → Audit log** | Platform entries; of companies only the groups marked in the next table | `platform.audit.view` |

### Groups (T-181)

Each audit action belongs to one group:

| Group                                | Contains                                                           | Extra right for the company page | System Owner |
| ------------------------------------ | ------------------------------------------------------------------ | -------------------------------- | ------------ |
| Sign-in and security                 | `auth.*`, `tenant.*`                                               | `users.view`                     | Yes          |
| Users and roles                      | `user.*`, `role.*`                                                 | —                                | No           |
| Company and settings                 | `company.*`, lists, templates, matrix                              | —                                | No           |
| Registration, subscription, payments | `registration.*`, `subscription.*`, `payment.*`, trial, suspension | `subscription.view`              | Yes          |
| Projects and structure               | `project.*`, `place.*`                                             | —                                | No           |
| One group per module                 | Actions, inspections, safety events, …                             | —                                | No           |
| Documents, files and reports         | `document.*`, `file.*`, `report.*`                                 | —                                | No           |

### Values

An entry opens to show old and new values, side by side. Three rules:

| Rule     | For                                                                                                                                           | Shown                                      |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `open`   | Actions whose values hold nothing personal. Decided one by one.                                                                               | All values                                 |
| `fields` | Workforce profiles, events and others with some personal values                                                                               | Named safe fields; the others as "changed" |
| `hidden` | Medical, personal documents, emergency contacts, injured persons, witnesses, restricted documents, **and every action nobody has decided on** | "Details hidden"                           |

Restricted documents: the title is hidden too, unless the reader may open the document now.

## Actors

Holders of `audit.view`; System Owner.

## Preconditions

- Online.

## User Flow

1. Auditor → **Settings → Audit log**. The last 7 days, newest first.
2. Filter: person **Omar Khalid**, group **Permits**, 1 – 31 December.
3. "Omar Khalid · approved step · RMX-02-PTW-0031 · 12 Dec, 09:14" → opens the entry → link to the permit, if the auditor may view it.

## Functional Requirements

The system shall:

1. Show per entry: time (company time zone and format), person or "System", action in words, record with its number, project, and "Refused" for a failure.
2. Filter by period (default 7 days, at most 92 days), person, group, action, project and outcome. Filters stand in the address (T-162).
3. Page with a cursor, 50 entries at a time (T-182). No total number.
4. Offer "All entries of this record" from an entry.
5. Give every action a name in English and Arabic. A test fails when one is missing.
6. Apply the value rules on the server. The answer says `hidden: true`, never the value.
7. Name former users as former.
8. Show the IP address, device and browser only to holders of `users.view`.
9. Limit the platform page to the marked groups in the **SQL condition**, not after reading.
10. Record opening the page: one entry `audit.viewed` per person and hour, with the filters.

## Validation Rules

| Field  | Rule                         | Message                             |
| ------ | ---------------------------- | ----------------------------------- |
| Period | At most 92 days, start ≤ end | "Choose a period of up to 92 days." |
| Person | A user of this company       | Unknown id: no results, no name     |

## Permission Rules

As the tables above. There is no route to write, change or delete.

## Database Impact

Index (`company_id`, `actor_user_id`, `occurred_at`) on `audit_log`. No column, no change to rows.

## API Requirements

- `GET /audit-log?from=&to=&person=&group=&action=&project=&outcome=&entity=&before=` → `{ items, nextBefore }`.
- `GET /audit-log/{id}` → the entry with permitted values.
- `GET /platform/audit-log` and `/{id}` → the same, with `company=` in place of `project=`.

## UI Requirements

- On a phone: cards, filters in a full-screen panel. From 1024 px: a table.
- Old and new values as a table "Before / After" with field names in the reader's language; an unknown field by its key.
- Times and codes left to right in Arabic.

## Error Handling

| Case                         | Response                                                          |
| ---------------------------- | ----------------------------------------------------------------- |
| Period too long              | `422 VALIDATION_FAILED`                                           |
| Entry of another company     | `404`                                                             |
| Values cut at 32 KB (PLT-01) | "Too long to show completely" and the stored beginning, if `open` |

## Notifications

None.

## Audit Requirements

`audit.viewed` (FR-10).

## Acceptance Criteria

- Every action a user can do today appears with a readable name.
- An auditor sees that a medical record was changed, by whom and when, and none of its content.
- The System Owner finds the suspension of a company, and no inspection of it.
- No sign-in entries for an auditor without `users.view`.
- With 500,000 entries a page answers in under 1 second.

## Test Scenarios

- **Positive:** each filter, combinations, paging with entries of the same millisecond, both languages, former user, system entries.
- **Negative:** the masking fixture of the overview; an unregistered action in the table; another company's id in every filter; `UPDATE` and `DELETE` still refused by the database.

## Future Improvements

Export (O-372); a retention period after Q-05; linking entries by checksum so that a change outside the app is noticed.
