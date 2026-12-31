# US-084 — Manage Permissions

| Field    | Value                                                      |
| -------- | ---------------------------------------------------------- |
| Epic     | Epic 14 — Administration (Doc 14)                          |
| Priority | Should                                                     |
| Status   | Done (accepted 2026-12-31)                                 |
| Sources  | Doc 07 §5, §9, §16; US-009; T-30; D-44 (O-44, O-54); O-354 |

## Business Goal

"Why can supervisors suddenly do this?" has an answer.

## User Story

As a **Company Administrator**, I want to see who changed a role's permissions and when, so that I can explain or undo it.

## Description

Changing permissions exists since Sprint 5 (US-009): switches per role, "Changed from default", reset. The role page gets a tab **History**, read from the audit log. The new permissions of this sprint appear in the existing switches.

## Actors

Holders of `roles.view`. Changing stays with `roles.permissions.edit`.

## Preconditions

Signed in on the company's subdomain.

## User Flow

1. Role **Supervisor** → **History**: "Sara Ahmed · 3 Jan 2027, 10:15 · added: Issue PPE · removed: Approve permits".
2. To undo it, the administrator uses the switches.

## Functional Requirements

The system shall:

1. List the entries `role.permissions.changed` and `role.permissions.reset` of this role in this company, newest first, 25 per page.
2. Show added and removed permissions by their names in the reader's language.
3. Show a permission that no longer exists by its code.

## Validation Rules

None.

## Permission Rules

`roles.view`. `audit.view` isn't needed: the reader sees the present permissions anyway.

## Database Impact

None. Uses the audit log's index by record.

## API Requirements

- `GET /roles/{roleCode}/history?before=` → `{ items: [{ at, actorName, added, removed, reset }], nextBefore }`.

## UI Requirements

Words "Added" and "Removed" besides the icons. Empty: "This role has the platform's default permissions."

## Error Handling

Unknown role: `404`.

## Notifications

`role.permissions.changed` exists.

## Audit Requirements

None: reading only.

## Acceptance Criteria

- Every change saved on the page appears in the history with its difference.
- Changes from before this sprint appear too.

## Test Scenarios

- **Positive:** change, reset, several pages, both languages.
- **Negative:** another company's changes; a removed permission code.

## Future Improvements

Comparing two roles side by side.
