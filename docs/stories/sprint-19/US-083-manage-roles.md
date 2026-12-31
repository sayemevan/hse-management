# US-083 — Manage Roles

| Field    | Value                                                   |
| -------- | ------------------------------------------------------- |
| Epic     | Epic 14 — Administration (Doc 14)                       |
| Priority | Should                                                  |
| Status   | Done (accepted 2026-12-31)                              |
| Sources  | Doc 07 §4, §8; US-008, US-009; D-44 (O-44, O-47); O-354 |

## Business Goal

Before a role is changed, the administrator knows whom it affects.

## User Story

As a **Company Administrator**, I want to see who holds a role, so that I can check access and correct it.

## Description

Most of this story exists since Sprint 5: the list of the 13 roles with their number of users, and giving, changing and ending roles on the user page (US-008). What is missing is the way from the number to the people.

The role page gets a tab **People**: everyone who holds the role now or from a later date, as company role or on a project. Roles stay fixed (O-44).

## Actors

Holders of `roles.view` and `users.view`.

## Preconditions

Signed in on the company's subdomain.

## User Flow

1. **Settings → Roles** → Safety Officer, 6 people → **People**.
2. "Sara Ahmed · RMX-02 · until 31 Mar 2027" → opens the user page → **Edit** (US-008).

## Functional Requirements

The system shall:

1. List per person: name, status, company role or project, and dates.
2. Filter by project, and show those ending within 30 days first when asked.
3. Count active people as the roles list does. Suspended people are listed and marked, but not counted.
4. Make the number on the roles list a link to this tab.

## Validation Rules

None.

## Permission Rules

Both permissions. With `roles.view` only, the tab isn't shown; the number stays.

## Database Impact

None.

## API Requirements

- `GET /roles/{roleCode}/holders?project=&ending=&page=` → `[{ userId, fullName, status, scope, project, validFrom, validUntil }]`.

## UI Requirements

Cards on a phone, a table from 1024 px. Empty: "Nobody holds this role."

## Error Handling

Unknown role: `404`.

## Notifications

None.

## Audit Requirements

None: reading only.

## Acceptance Criteria

- The number on the roles list equals the active people on the tab.
- A person with the role on two projects has two lines and counts once.

## Test Scenarios

- **Positive:** company role, project role, both; a role that starts later.
- **Negative:** ended roles; archived people; another company; without `users.view`.

## Future Improvements

Custom roles (Doc 07 §17).
