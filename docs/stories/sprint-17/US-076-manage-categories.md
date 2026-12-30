# US-076 — Manage Categories, Folders and Tags

| Field    | Value                                                                                                                               |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 12 — Documents (Doc 14); Epic 14 (Doc 29)                                                                                      |
| Priority | Must                                                                                                                                |
| Status   | Approved                                                                                                                            |
| Sources  | Doc 29 "Folder Structure", "Categories"; Doc 08 §11 "Future document categories should be configurable"; T-152; O-311, O-312, O-323 |

## Business Goal

Documents are kept the same way on every project, so people know where to look.

## User Story

As an **HSE Manager**, I want to set our document categories and folders, so that every project files its documents the same way.

## Description

### Categories (company-wide)

**Settings → Document categories**: name in English and Arabic (at least one, 2–60 each), order, active or retired. Up to 50. A retired category stays on its documents and isn't offered for new ones. Categories are never deleted.

Starter list, added once per company (`seed_mark`), for PO review:

| English                          | Arabic                     |
| -------------------------------- | -------------------------- |
| Policy                           | سياسة                      |
| Procedure                        | إجراء                      |
| Safety plan                      | خطة السلامة                |
| Method statement                 | بيان طريقة العمل           |
| Site layout and drawings         | مخطط الموقع والرسومات      |
| Safety data sheet (SDS)          | صحيفة بيانات السلامة       |
| Permit or licence from authority | تصريح أو رخصة من جهة رسمية |
| Contract and insurance           | عقد وتأمين                 |
| Report                           | تقرير                      |
| Other                            | أخرى                       |

### Folders (per library)

Up to 3 levels and 200 folders. Names are 1–80 characters, unique in their parent ignoring case. Folders can be renamed, moved within the library and deleted when they contain no document and no folder. Deleted documents don't block this: a restored document whose folder is gone goes to the top level.

A folder has no access rule of its own. If it holds documents the reader can't see, the shown count covers only visible ones. When a manager can't delete a folder, they can see why, because `.manage` sees every document in the library.

### Tags

Typed on a document (US-075). A tag filter lists the tags of visible documents only.

## Actors

`documents.settings.manage` (categories); `.manage` of the library (folders).

## Preconditions

- As PLT-43.

## User Flow

1. Settings → Document categories → **Add** "Training material" / "مواد تدريبية".
2. RMX-02 → Documents → **New folder** "Lifting" → moves four documents into it.

## Functional Requirements

The system shall:

1. Add starter categories once; a renamed or retired one doesn't come back.
2. Refuse names already used in either language.
3. Refuse a folder move that makes a loop or a fourth level.
4. Move up to 50 selected documents in one request; all of them or none.

## Validation Rules

As above.

## Permission Rules

As Actors. Everyone with `.view` reads categories and folders.

## Database Impact

`document_category`: names, name keys, `position`, `status`, `seed_key`. `document_folder`: `company_id`, `project_id`, `parent_id`, `name`, `name_key`.

## API Requirements

- Category and folder routes as the overview.
- `POST L/move` `{ documentIds, folderId }`.

## UI Requirements

- Folders show first, then documents, with a path at the top ("Documents / Lifting") that follows the reading direction.
- On a phone, moving uses a folder picker, not dragging.

## Error Handling

| Case                      | Response                        |
| ------------------------- | ------------------------------- |
| More than 50 categories   | `422 DOCUMENT_CATEGORY_LIMIT`   |
| Folder limit or 4th level | `422 DOCUMENT_FOLDER_LIMIT`     |
| Folder not empty          | `409 DOCUMENT_FOLDER_NOT_EMPTY` |
| Name used                 | `409` with the field            |

## Notifications

None.

## Audit Requirements

`document_category.created`, `.updated`, `.retired`, `.reactivated`; `document_folder.created`, `.renamed`, `.moved`, `.deleted`; `document.updated` for each moved document.

## Acceptance Criteria

- A new category is offered on every project at once; a retired one isn't, and its documents keep it.
- A folder with a document can't be deleted.
- A company that already exists gets the ten categories once.

## Test Scenarios

- **Positive:** order; retire and reactivate; three levels; bulk move; restore into a deleted folder.
- **Negative:** loop; fourth level; folder of another project; same name in Arabic; 51 documents in one move.

## Future Improvements

Folder templates copied to each new project; folder access.
