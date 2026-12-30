# US-111 — Document Versions

| Field    | Value                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------ |
| Epic     | Epic 14 — Document Management (Doc 29, story added per O-307)                                    |
| Priority | Must                                                                                             |
| Status   | Approved                                                                                         |
| Sources  | Doc 29 "Version History", rule 3, "Update Version"; Master Rules "Version History"; T-153; O-327 |

## Business Goal

Everyone uses the current version, and the company can show what was valid before.

## User Story

As a **Safety Officer**, I want to upload a new version of a document, so that the team gets the current one and the old one isn't lost.

## Description

**New version** on the document page: one file and a **change note** (required, 3–500). The file may be another allowed type. The number, title and address stay the same; readers get the new version at once.

**Versions** lists all of them, newest first: number, note, who, when, size, **Preview** and **Download**. Old ones are marked "Old version" in words.

A mistake is corrected with **Use this version again** on an old version. It adds a new version that points at the same stored file, with the note "Version 2 used again" and an optional addition. Nothing is removed.

**Follow**: any reader can follow a document and is told about new versions.

Up to **100 versions**. Every version's file counts against storage; a file used again counts once.

## Actors

`documentAccess.update` holders; every reader (list, follow).

## Preconditions

- The document isn't deleted; the project isn't archived.

## User Flow

1. Opens **Lifting method statement** → **New version** → picks the file, writes "New crane, load table changed" → **Save**.
2. Followers get "New version of Lifting method statement (v3)".

## Functional Requirements

The system shall:

1. Number versions 1, 2, 3 … without gaps.
2. Add the version and make it current in one batch.
3. Refuse a file identical to the current version.
4. Update the document's search text with the new file name.
5. Refuse changes to an existing version, by route and in SQL.

## Validation Rules

File rules as US-075.

## Permission Rules

New version: `documentAccess.update`. Reading old versions: `documentAccess.view`.

## Database Impact

`document_version`: `document_id`, `number`, `file_id`, `note`, `reused_from`, `checksum`, `created_at/by`; unique (`document_id`, `number`). `document_follower` (`document_id`, `user_id`).

## API Requirements

- `POST L/{id}/versions` multipart, or `{ reuse: versionId, note? }`, with the document's `version`.
- `PUT`, `DELETE L/{id}/follow`.

## UI Requirements

- An old version's preview has a banner: "Old version 1. The current version is 3." with a link.

## Error Handling

| Case                         | Response                     |
| ---------------------------- | ---------------------------- |
| Same file as current         | `409 DOCUMENT_SAME_FILE`     |
| 101st version                | `422 DOCUMENT_VERSION_LIMIT` |
| Someone else added a version | `409 CONFLICT`               |

## Notifications

`document.version_added` to followers and earlier uploaders who may still view it, except the person who did it (T-41).

## Audit Requirements

`document.version_added` with number, note and checksum.

## Acceptance Criteria

- Doc 29 rule 3: after three uploads, versions 1 and 2 still open and are unchanged.
- Two people adding a version at once: one succeeds, the other is asked to look again.
- A follower who lost access gets no notification.

## Test Scenarios

- **Positive:** PDF replaced by Word; version used again; storage counted once for it; follow and unfollow.
- **Negative:** same file; stale version; Worker adds a version; update in SQL; deleted document.

## Future Improvements

Approval before a version becomes current; comparing versions; "read and understood".
