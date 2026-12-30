# PLT-43 — Document Module: Model, Visibility, History Protection, Daily Job

| Field    | Value                                                                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Epic     | Platform enabler (Doc 29 — Epic 14: Document Management)                                                                                         |
| Priority | Must                                                                                                                                             |
| Status   | Approved                                                                                                                                         |
| Sources  | Doc 29 (all); Doc 08 §11; Master Rules "File Management", "Module Independence", Rule 15; T-49, T-60; T-152 – T-157; O-309, O-310, O-315 – O-319 |

## Business Goal

The company has one safe place for its documents, where nobody sees what they shouldn't and nothing disappears by accident.

## User Story

As an **HSE Manager**, I want every company and project document in one place with one access rule, so that I can trust what people see.

## Description

### Two libraries, one model (T-152, O-309)

A document belongs to the **company library** or to **one project**, chosen by where it is uploaded, and never moves. Numbers are `DOC-{0001}` and `{project code}-DOC-{0001}` (O-315).

### Visibility (T-154)

| Right     | Company library     | Project                                                   |
| --------- | ------------------- | --------------------------------------------------------- |
| `view`    | `documents.view`    | `projects.documents.view`                                 |
| `update`  | `documents.manage`  | `.manage`, or `.upload` for a document the person created |
| `manage`  | `documents.manage`  | `projects.documents.manage`                               |
| `restore` | `documents.restore` | `documents.restore`                                       |

`.manage` includes `view`. For a **restricted** document, `view` and `update` also need one of: a listed role, being listed by name, being its creator, or `.manage` (O-316). A deleted document is visible only through `documents.restore`.

The rule exists once as a function and once as an SQL condition; both are tested against each other.

### Links to other modules (O-310)

The project tab has a section **Kept elsewhere**: the approved emergency plan and the number of approved risk assessments, each only for readers who may open them. They come from `EmergencyDirectory` and `RiskAssessmentDirectory`.

### History protection

Triggers refuse `DELETE` on `document` and `document_version`, and any `UPDATE` of a version's document, number, file, checksum, author and time.

### Daily job `documents.purge` (T-155, O-317)

After `files.purge`: for each document deleted more than 90 days ago, it marks the files of all its versions as deleted and sets `files_removed_at`. The existing file purge removes the bytes 30 days later. Up to 200 documents per run; safe to run twice.

### Module contract

`index.ts` exports the routes, the job, the search source (PLT-44) and `DocumentDirectory` (`viewableRoute`, `countForProject`).

## Actors

Everyone with `.view`; document managers; the Company Administrator; the daily job.

## Preconditions

- Permissions and starter categories seeded.

## User Flow

1. A Safety Officer opens RMX-02 → **Documents** → sees folders, documents and links to the emergency plan.
2. A Worker opens the same tab and doesn't see the restricted contract.

## Functional Requirements

The system shall:

1. Keep every document in exactly one library.
2. Apply `documentAccess` to every route, list, count, file, notification and search result.
3. Answer `404` for a document the reader can't see.
4. Serve files only through the module (`MODULE_SERVED_CATEGORIES`).
5. Refuse changes on archived projects and in read-only mode, while reading keeps working.
6. Never remove a file of a document that is still recoverable.

## Validation Rules

Paging 25, up to 100. Up to **5,000 documents per library**.

## Permission Rules

As the overview's table (O-326).

## Database Impact

| `document` column                           | Rule                                           |
| ------------------------------------------- | ---------------------------------------------- |
| `id`, `company_id`                          | UUID v7; not null                              |
| `project_id`                                | FK `project`, null for the company library     |
| `number`                                    | integer; unique per library                    |
| `own_number`, `own_number_key`              | optional; unique per library while not deleted |
| `title`, `description`, `tags`              | text, text, JSON                               |
| `category_id`, `folder_id`                  | FK; folder optional                            |
| `access`                                    | `open`, `restricted`                           |
| `current_version_id`                        | the version readers get                        |
| `search_key`                                | T-159                                          |
| `deleted_at`, `deleted_by`, `delete_reason` | nullable                                       |
| `files_removed_at`                          | nullable                                       |
| `version`, audit columns                    | —                                              |

Uniqueness uses partial indexes, one for company rows and one for project rows. Indexes: (`company_id`, `project_id`, `folder_id`), (`company_id`, `category_id`), (`deleted_at`). `company_counter` (`company_id`, `kind`, `next_value`).

## API Requirements

As the overview. `GET L` returns items, `total`, folders of the current level and `access`.

## UI Requirements

- The tab is called **Documents** / **المستندات**. Status and access are shown in words with an icon.
- Without `.view` the tab and the home page link are hidden.

## Error Handling

| Case                         | Response                     |
| ---------------------------- | ---------------------------- |
| No `.view`                   | `403`                        |
| Hidden or unknown document   | `404`                        |
| Stale `version`              | `409 CONFLICT`               |
| Change of a deleted document | `409 DOCUMENT_LOCKED`        |
| Archived project             | `409 PROJECT_ARCHIVED`       |
| Read-only company            | `403 SUBSCRIPTION_READ_ONLY` |

## Notifications

None here; see US-111.

## Audit Requirements

`document.created`, `.updated`, `.version_added`, `.access_changed`, `.deleted`, `.restored`, `.files_removed`; `.viewed` and `.downloaded` per O-319. Project timeline: added, new version, deleted, restored. **Restricted documents don't appear on the timeline.**

## Acceptance Criteria

- Doc 29 rule 1: a document has a company, and at most one project.
- Doc 29 rule 2: for every role, a restricted document is either fully visible or absent everywhere.
- A file of a document deleted 31 days ago can still be restored.
- No history row can be deleted, by route or in SQL.

## Test Scenarios

- **Positive:** both libraries; the function and the SQL condition agree for 13 roles; job run twice; numbers under parallel uploads.
- **Negative:** another company's id; a project document through the company address; a version's file through the generic file route; delete in SQL; archived project; read-only company.

## Future Improvements

Moving a document between libraries; approval; documents kept offline.
