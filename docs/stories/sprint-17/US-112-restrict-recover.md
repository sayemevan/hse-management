# US-112 — Restricted Documents, Deletion and Recovery

| Field    | Value                                                                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 14 — Document Management (Doc 29, story added per O-307)                                                                                              |
| Priority | Must                                                                                                                                                       |
| Status   | Approved                                                                                                                                                   |
| Sources  | Doc 29 "Document Permissions", rules 2, 4; Master Rules "Critical business records should never be permanently deleted"; T-154, T-155; O-316, O-317, O-319 |

## Business Goal

Contracts and sensitive reports reach only the people they are for, and a wrong click never loses a document.

## User Story

As a **Project Manager**, I want to limit who sees a document and to have deleted ones recovered, so that sensitive documents are safe and mistakes can be undone.

## Description

### Restricting (O-316)

**Who can see this** on the document page, for `.manage` holders:

- **Everyone with access to this library**, or
- **Restricted**: any mix of roles and up to 50 named people.

In a project, roles are project roles; in the company library, company roles. People come from those who can already open the library: a restriction only narrows access, never widens it. The page always states: "Also visible to the person who uploaded it and to document managers", with the managers' names.

A person who leaves the project loses access through the normal rule; their name stays on the list, marked "No longer on this project".

### Deleting

`.manage` holders delete with a **reason** (3–500). The document leaves every list, search and count. The confirmation says: "A company administrator can restore it until 30 March 2027. After that its files are removed."

### Recovery (O-317)

**Deleted documents**, for `documents.restore` holders: both libraries, with who deleted it, why, and the days left. **Restore** brings back all versions, tags and access. If its own number is in use by now, it returns without it and the page says so. If its folder is gone, it returns to the top level.

After 90 days only the record is left, marked "Files removed", and it can't be restored.

## Actors

`.manage` holders; `documents.restore` holders.

## Preconditions

- As PLT-43. Restoring into an archived project is refused.

## User Flow

1. The Project Manager restricts **Subcontract 14** to Project Managers and one Consultant.
2. Someone deletes the wrong layout → the administrator opens **Deleted documents** → **Restore**.

## Functional Requirements

The system shall:

1. Apply a restriction to every version, old and new, from the next request on.
2. Hide a restricted document completely: no title in lists, search, counts, timeline, notifications or errors.
3. Refuse **Restricted** with no role and no person, unless the user confirms "Only document managers and me".
4. Write deletion and audit entry in one batch.
5. Keep the files while the document can be restored.

## Validation Rules

As above.

## Permission Rules

Restrict and delete: `.manage`. See deleted and restore: `documents.restore`.

## Database Impact

`document_access`: `document_id`, `kind` (`role`, `user`), `role` or `user_id`; unique per pair. Deleted columns on `document`.

## API Requirements

- `PUT L/{id}/access` `{ access, roles, userIds, version }`; `GET L/{id}/access/options`.
- `DELETE L/{id}` `{ reason, version }`; `GET /documents/deleted`; `POST /documents/{id}/restore`.

## UI Requirements

- Restricted documents show a lock icon and the word "Restricted".
- Days left are in words; under 7 days they also have a warning icon.

## Error Handling

| Case                                | Response                      |
| ----------------------------------- | ----------------------------- |
| Person can't open the library       | `422` on the field            |
| Restore after the files are removed | `409 DOCUMENT_RECOVERY_ENDED` |
| Restore into an archived project    | `409 PROJECT_ARCHIVED`        |

## Notifications

None. Granting access tells nobody; the person who adds them can say why.

## Audit Requirements

`document.access_changed` (old and new), `document.deleted` (reason), `document.restored`, `document.files_removed`.

## Acceptance Criteria

- Doc 29 rule 2: a user outside the list gets `404` on the page and on the file address, and finds nothing in search.
- Doc 29 rule 4: an administrator restores a document with all its versions.
- After 90 days the files are gone, and number, title, versions and checksums are still in the record.

## Test Scenarios

- **Positive:** by role, by person, both; back to open; restore with a used own number; restore into a missing folder.
- **Negative:** restricted document for each role; Project Manager opens the deleted list; restore on day 91; delete without a reason; access list naming someone from another project.

## Future Improvements

Folder access; requests for access; an adjustable recovery period.
