# US-075 — Upload Documents

| Field    | Value                                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 12 — Documents (Doc 14); Epic 14 (Doc 29)                                                                       |
| Priority | Must                                                                                                                 |
| Status   | Approved                                                                                                             |
| Sources  | Doc 29 "Upload Documents", rule 1, User Flow; Doc 08 §11; Master Rules §5; T-152, T-156; O-309, O-313 – O-315, O-323 |

## Business Goal

The right document is on the platform minutes after it is issued, not in someone's email.

## User Story

As a **Safety Officer**, I want to upload the project's documents with a clear title and category, so that the team finds them.

## Description

**Upload** on the project's Documents tab or in the company library. The user picks files, then fills in one form:

| Field       | Rule                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------- |
| Files       | 1–10; types and size per O-313                                                               |
| Title       | Required, 2–150; suggested from the file name; one per file                                  |
| Category    | Required, an active category                                                                 |
| Folder      | Optional; the open folder is suggested                                                       |
| Own number  | Optional, up to 40; only when one file is chosen                                             |
| Description | Optional, up to 1,000                                                                        |
| Tags        | Optional, up to 10, 2–30 characters each; earlier tags are suggested                         |
| Access      | **Everyone with access to this library** (default) or **Restricted**, for `.manage` (US-112) |

Each file becomes its own document at version 1. Files are sent one after another with progress. A failed file shows its reason and **Try again**; the others stay.

The **list** shows title, number, category, version, who and when. It can be searched and filtered (US-080), and sorted by newest, title or number. With a search or filter it covers all folders and names each document's folder.

Title, category, folder, own number, description and tags can be edited later. The file changes only through a new version (US-111).

## Actors

`.upload` and `.manage` holders in a project; `documents.manage` holders in the company library.

## Preconditions

- The project isn't archived; the company isn't read-only; the plan has storage left.

## User Flow

1. RMX-02 → **Documents** → **Upload** → picks `Method statement - lifting.pdf` and `Layout.docx`.
2. Category "Method statement" for both, corrects the titles → **Upload 2 files**.
3. Both appear at the top: `RMX-02-DOC-0007`, `RMX-02-DOC-0008`.

## Functional Requirements

The system shall:

1. Check size, real type and plan storage before storing anything.
2. Create the document, its version and the audit entry in one batch.
3. Give a number without gaps from failed uploads (T-60).
4. Warn when the same file is already in this library and readable by the user, naming it; the user may continue.
5. Clean file names as PLT-07 does, with extensions for Word and Excel.

## Validation Rules

As the table. Own numbers are unique in the library, ignoring case.

## Permission Rules

Project: `projects.documents.upload` or `.manage`. Company library: `documents.manage`. Editing: `documentAccess.update`.

## Database Impact

`document`, `document_version`, `file` (category `document_file`), counters.

## API Requirements

- `POST L` multipart, one file per request, with the fields above → `201`.
- `GET L?folder=&category=&tag=&type=&uploader=&from=&to=&access=&search=&sort=&offset=&limit=`.
- `GET`, `PATCH L/{id}` with `version`.

## UI Requirements

- The form is full-screen on a phone. The picker offers files, photos and the camera.
- Leaving during an upload asks first.
- Empty state: "No documents yet. Upload the safety plan or the site layout first."
- Numbers and file names are in `<bdi>`; file type is shown in words.

## Error Handling

| Case                     | Response                                       |
| ------------------------ | ---------------------------------------------- |
| Type not allowed, macros | existing file type error, naming allowed types |
| Too large                | existing size error with the limit             |
| Plan storage full        | existing storage error                         |
| Own number used          | `409 DOCUMENT_NUMBER_TAKEN`                    |
| Retired category         | `409 DOCUMENT_CATEGORY_INACTIVE`               |

## Notifications

None (O-327).

## Audit Requirements

`document.created`, `document.updated` with old and new values.

## Acceptance Criteria

- Three files, one of them a renamed `.exe`: two are uploaded and the third is refused with its reason.
- A `.docx` with macros or a plain ZIP renamed to `.docx` is refused.
- A Foreman sees the tab without **Upload**, and the API refuses the request.

## Test Scenarios

- **Positive:** each file type; both libraries; ten files; edit; duplicate warning.
- **Negative:** 21 MB; empty file; storage full; inactive category; another project's folder; archived project; read-only company; stale edit.

## Future Improvements

Larger files uploaded directly to storage; drag and drop of whole folders.
