# Sprint 17 — Documents & Search

**Status: DONE — accepted by the Product Owner on 2026-12-31 (D-82).** Approved by the Product Owner on 2026-12-31 (D-80), including technical decisions T-152 to T-163 and the proposed answers to open points O-307 to O-327 (D-81). O-313 answers **Q-31** for document files, O-320 answers **Q-35** (global search).

## Goal

"Documents are organizational knowledge and should remain secure, searchable and fully traceable" (Doc 29). "Users should never need to remember where information is stored" (Doc 05 §9).

**Documents** (Doc 29 flow: Upload Document → Select Category → Assign Project → Save → View / Download → Update Version):

- upload documents to the **company library** or to a **project** (US-075);
- organise them with **categories, folders and tags** (US-076);
- **preview** (US-077) and **download** (US-078) them;
- add a **new version** without losing the old one (US-111);
- **restrict** a document to some roles or people, and **recover** a deleted one (US-112).

**Search** (Master Rules §8: "Use one global search system across the platform"):

- find any record by number, title or name, in **Arabic or English**, from every page (US-079);
- narrow the results, and every main list, with **filters** (US-080);
- **save** a set of filters and use it again (US-081).

## Scope

| ID     | Title                                                             | Type             | Spec                                   |
| ------ | ----------------------------------------------------------------- | ---------------- | -------------------------------------- |
| PLT-43 | Document module: model, visibility, history protection, daily job | Platform enabler | [PLT-43](PLT-43-document-module.md)    |
| PLT-44 | Search engine: sources, search keys, Arabic matching              | Platform enabler | [PLT-44](PLT-44-search-engine.md)      |
| US-075 | Upload documents                                                  | User story       | [US-075](US-075-upload-documents.md)   |
| US-076 | Manage categories (and folders, tags)                             | User story       | [US-076](US-076-manage-categories.md)  |
| US-077 | Preview documents                                                 | User story       | [US-077](US-077-preview-documents.md)  |
| US-078 | Download documents                                                | User story       | [US-078](US-078-download-documents.md) |
| US-111 | Document versions                                                 | User story (new) | [US-111](US-111-document-versions.md)  |
| US-112 | Restricted documents, deletion and recovery                       | User story (new) | [US-112](US-112-restrict-recover.md)   |
| US-079 | Global search                                                     | User story       | [US-079](US-079-global-search.md)      |
| US-080 | Advanced filter                                                   | User story       | [US-080](US-080-advanced-filter.md)    |
| US-081 | Saved filters                                                     | User story       | [US-081](US-081-saved-filters.md)      |

**Nine user stories and two enablers.** The two halves are independent except that documents are one of the search sources, so the build can stop cleanly after the documents half (O-308).

**Out of scope:**

- OCR, AI document search, automatic classification (Doc 29 "Out of scope"), and searching the **text inside** a file.
- Document approval, "read and understood" confirmations, expiry and review reminders. Expiry reminders are US-074 (Sprint 19).
- Editing files in the app, previewing Word and Excel files, drawings in DWG format, videos (Q-32).
- Sharing with people who have no account, public links, bulk download as ZIP.
- Offline documents and offline search (O-318).
- Calendar, dashboards, exports and reports (Sprints 18, 19).

**Known gaps in the workspace:** `packages/config-eslint`, `scripts/check-web-i18n.mjs` and the `.claude/commands/` files named in `docs/06_PROMPTS.md` are missing. This sprint doesn't restore them unless the PO asks.

## Decisions applied

D-02 (14 roles), D-14 and D-21 (Arabic and English), D-18 and D-30 (read-only mode), D-28 (plan storage). O-45 (company-wide roles), O-50 and O-53 (archived projects), O-61 (in-app only). T-32 (permissions read per request), T-35 (module boundaries), T-41 (access checked when opened), T-46 ("no more than you hold"), T-49 (module-served files), T-52 (Arabic normalisation), T-60 (record numbers), T-93, T-101, T-120, T-139, T-151 (one access rule per module), T-124 (undeletable history). See [PO_DECISIONS.md](../../architecture/PO_DECISIONS.md).

The four Doc 29 rules are acceptance criteria.

### Reused from earlier sprints

| Earlier piece                                              | Used here as                               |
| ---------------------------------------------------------- | ------------------------------------------ |
| File storage service, plan quota (Sprints 3, 4)            | Storage of every document version          |
| `normalizeSearchText` and `search_key` columns (Sprint 7)  | The matching rule of the one search engine |
| List visibility conditions of each module (Sprints 8 – 16) | The access rule of each search source      |
| `seed_mark` (Sprint 16)                                    | Starter categories, added once per company |
| Record numbers (Sprint 8)                                  | Document numbers                           |
| `viewableRoute` of each directory (T-41)                   | Opening a result or a notification         |

### Found while reading the code

- Searches in **permits, risk assessments and safety events** compare the raw text, so "احمد" doesn't find "أحمد". The inspection list searches by number only. PLT-44 moves them to the shared rule.
- Cloudflare D1 limits a `LIKE` pattern to **50 bytes** ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). An Arabic letter takes two bytes, so existing searches that use `LIKE` can fail after about 24 Arabic letters, although they accept 100 characters. This comes from the documented limit; it hasn't been reproduced. PLT-44 replaces `LIKE` with `instr`, as the equipment list already does.
- On five lists (safety events, permits, risk assessments, toolbox talks, projects) filters aren't kept in the address, so they are lost on return. Doc 05 §10 asks for them to persist; US-080 covers it.

## Technical decisions (approved, D-80)

| ID    | Decision                                                                                                                                                                                                                                                                                     | Why                                                                                                                                                           |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T-152 | A new **`document` module** (API `apps/api/src/modules/document/`, web `apps/web/src/modules/documents/`, contracts `packages/shared/src/documents/`) with one `document` table for both libraries. `project_id` null means the company library.                                             | Doc 29 rule 1. One model, one screen, two places.                                                                                                             |
| T-153 | **Versions are rows** (`document_version`), numbered 1, 2, 3 … Each points at its own stored file. `document.current_version_id` names the current one. A trigger refuses changes to a version's file, number and author.                                                                    | Doc 29 rule 3; the T-95 pattern.                                                                                                                              |
| T-154 | One access function `documentAccess(principal, document, granted)` → `{ view, update, manage, restore }`, and one SQL condition with the same rule, used by lists, counts, search, files and notifications. A test compares the two for every role.                                          | T-93 and T-139 patterns. A restricted document must not leak through a count or a search result.                                                              |
| T-155 | **Deleting a document sets `deleted_at` on the document only.** Its `file` rows stay active, so the existing 30-day file purge can't touch them. After the recovery period the job `documents.purge` hands the files to that purge.                                                          | `files.purge` deletes the bytes of files marked deleted; marking them at once would limit recovery to 30 days.                                                |
| T-156 | **Word and Excel files are recognised by content**: a ZIP signature plus `[Content_Types].xml` and a `word/` or `xl/` part. Files with a macro part (`vbaProject.bin`) are refused, and so are other ZIP files. `detectFileType` keeps its contract for the existing categories.             | Names and declared types are never trusted (PLT-07 FR-3). Office files are ZIP archives, so the first bytes aren't enough.                                    |
| T-157 | Company documents need numbers, but `record_counter` belongs to a project. A small platform table **`company_counter`** does the same job per company.                                                                                                                                       | T-60 for the company library.                                                                                                                                 |
| T-158 | **One search engine with registered sources** (`platform/search`). Each module registers a source: its type, one SQL statement with **the module's own visibility condition**, and a mapper to a result. The engine sends all statements in one D1 `batch`. **No central copy of the data.** | Master Rules "Use one search engine". A central index would copy every module's access rules and could show what a list hides. One batch counts as one query. |
| T-159 | Every source has a stored **`search_key`** (T-52). Added to `project`, `inspection`, `permit`, `risk_assessment`, `safety_event`, `toolbox_talk` and `emergency_drill`, filled by a migration for existing rows.                                                                             | Arabic matching needs normalised text on both sides.                                                                                                          |
| T-160 | Matching uses **`instr` on `search_key`, one condition per word, all words required**, up to 6 words. `LIKE` is removed from every search. Arabic-Indic and Persian digits become 0–9 in `normalizeSearchText`; the migration refreshes existing keys.                                       | The 50-byte limit above. "حريق مخزن" finds "مخزن الحريق".                                                                                                     |
| T-161 | A **record number is matched exactly** and comes first: `RMX-02-PTW-0014`, or `PTW-14` and `14` in any project the reader may view.                                                                                                                                                          | Doc 05 §9 lists numbers first; a number has one right answer.                                                                                                 |
| T-162 | **Filters live in the address** of every main list, through one hook `useListFilters(listKey, schema)`, which also remembers the last filters in `sessionStorage`. A saved filter is the same set of parameters stored under a name.                                                         | Doc 05 §10; one mechanism for US-080 and US-081.                                                                                                              |
| T-163 | `saved_filter` stores **validated parameters**, never SQL or a URL. They are parsed again with the list's schema when used; unknown or invalid values are dropped with a notice.                                                                                                             | A list may change after the filter was saved.                                                                                                                 |

## Open points (accepted, D-81)

| ID    | Question                                                                                                                           | Proposed answer                                                                                                                                                                                                                                                                                                                                                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| O-307 | Doc 14 has four document stories, but Doc 29 also lists folders, version history, permissions, search and recovery. Which stories? | Keep **US-075 – US-081** and add **US-111** (versions) and **US-112** (restricted documents, deletion and recovery), continuing from O-285. Folders are part of US-076; document search is part of US-075's list and US-079.                                                                                                                                                         |
| O-308 | Is it too big for one sprint?                                                                                                      | **Keep one sprint** (nine stories; Doc 14 allows ten). If the PO prefers two deliveries, build documents first, then search.                                                                                                                                                                                                                                                         |
| O-309 | Company library and project documents?                                                                                             | **Both.** The company library holds policies, manuals and procedures; each project has a **Documents** tab. A document belongs to one of them and **can't move** in Phase 1.                                                                                                                                                                                                         |
| O-310 | Doc 08 §11 also names "Emergency Plan" and "Risk Assessments". Copy them here?                                                     | **No.** They have their own approval and revisions. The Documents tab shows **links** to the approved emergency plan and the approved risk assessments, for readers who may see them. Two copies could disagree.                                                                                                                                                                     |
| O-311 | Which starter categories?                                                                                                          | Ten, in English and Arabic, editable: Policy, Procedure, Safety plan, Method statement, Site layout and drawings, Safety data sheet (SDS), Permit or licence from an authority, Contract and insurance, Report, Other. Up to 50. Names in US-076 for review.                                                                                                                         |
| O-312 | Folders?                                                                                                                           | Yes, optional, **up to 3 levels** and 200 per library. Categories say **what** a document is, folders **where** it is kept.                                                                                                                                                                                                                                                          |
| O-313 | **Q-31** for documents?                                                                                                            | Category `document_file`: **PDF, Word (.docx), Excel (.xlsx), JPEG, PNG, WebP, up to 20 MB**. Old `.doc` and `.xls`, macros, ZIP and DWG are refused; drawings go in as PDF. The API holds an uploaded file in memory (128 MB per Worker instance), so a higher limit needs a different upload method.                                                                               |
| O-314 | Can several files be uploaded at once?                                                                                             | Up to **10**, each becoming its own document with the same category, folder and access. One failure doesn't stop the others.                                                                                                                                                                                                                                                         |
| O-315 | Document number?                                                                                                                   | Automatic: `{project code}-DOC-{0001}`, and `DOC-{0001}` in the company library. Plus an optional **own number** (such as `HSE-PR-012`), unique in its library.                                                                                                                                                                                                                      |
| O-316 | Who sees a **restricted** document?                                                                                                | The chosen **project roles** (company roles in the company library) and **named people**, the person who uploaded it, and holders of `.manage`. Others don't see that it exists. Nobody else can be locked out of managing it, so a restriction can't make a document unreachable.                                                                                                   |
| O-317 | How long can a deleted document be recovered, and by whom? **PO to confirm.**                                                      | **90 days**, by holders of `documents.restore` (Company Administrator by default). Then the files are removed, but the **document's record stays**: number, title, versions, checksums, who and when. Master Rules say critical records are never permanently deleted; keeping every file forever would fill the plan's storage. Deleted documents count against storage until then. |
| O-318 | Offline?                                                                                                                           | **No.** Documents and search are online only. A downloaded file stays on the device under the user's control.                                                                                                                                                                                                                                                                        |
| O-319 | Is viewing or downloading recorded?                                                                                                | **Downloads and views of restricted documents** are written to the audit log. Views of open documents aren't: that would be many entries of little use.                                                                                                                                                                                                                              |
| O-320 | **Q-35**: what does global search cover? **PO to confirm.**                                                                        | The **twelve record types** in the table below, with the fields listed there. Arabic and English, matching parts of words. Not searched: comments, text inside files, medical and personal data, emergency contacts, witnesses, users' accounts and the audit log.                                                                                                                   |
| O-321 | Search across projects?                                                                                                            | Yes: every project the reader may view, **including archived** ones, marked "Archived". The project page's search starts with that project selected.                                                                                                                                                                                                                                 |
| O-322 | Employees in search?                                                                                                               | For holders of `workforce.view` only: name, employee ID and employer. Foremen, Inspectors and Auditors keep the search on the project's Workforce tab.                                                                                                                                                                                                                               |
| O-323 | "Tags" (Doc 05 §9)?                                                                                                                | **On documents only**, up to 10 each. Other records have types and categories.                                                                                                                                                                                                                                                                                                       |
| O-324 | Do we keep what people search for?                                                                                                 | **No.** Search text isn't logged or audited. The last 5 searches are kept on the device and removed on sign-out.                                                                                                                                                                                                                                                                     |
| O-325 | Saved filters: private or shared?                                                                                                  | **Private**, up to **20 per list**. One may be the **default** for that list. Sharing with a team is a later improvement.                                                                                                                                                                                                                                                            |
| O-326 | New permissions and defaults?                                                                                                      | See the table below. Search and saved filters need **no permission**: they show only what the reader may already see.                                                                                                                                                                                                                                                                |
| O-327 | Who is told?                                                                                                                       | A new project document notifies nobody. **New version**: the previous uploaders, unless they did it, and anyone who chose **Follow**. In-app only (O-61).                                                                                                                                                                                                                            |

### What global search covers (O-320)

| Type             | Number         | Text searched                                                 | Who finds it                           |
| ---------------- | -------------- | ------------------------------------------------------------- | -------------------------------------- |
| Projects         | Project code   | Name, client                                                  | `projects.view`                        |
| Documents        | `DOC`, own no. | Title, description, tags, file name of the current version    | `documentAccess`                       |
| Inspections      | `INS`          | Template name (both languages), subject such as the equipment | As the inspection list                 |
| Safety events    | `EVT`          | Title                                                         | As the event list, plus own reports    |
| Permits          | `PTW`          | Work description                                              | As the permit list                     |
| Risk assessments | `RA`           | Title (current revision)                                      | As the assessment list                 |
| Actions          | `ACT`          | Title                                                         | As the action list, plus own actions   |
| Toolbox talks    | `TBT`          | Topic title, crew                                             | As the talk list                       |
| Equipment        | Asset code     | Name, serial number                                           | `equipmentAccess`                      |
| Waste records    | `WST`          | Same text as its list                                         | `projects.waste.view`                  |
| Drills           | `DRL`          | Title                                                         | As the drill list (unannounced hidden) |
| Workforce        | Employee ID    | Names (both), employer                                        | `workforce.view`                       |

Emergency response logs and PPE issues aren't searched: the first are read by few people, the second are found through the worker.

## Proposed default permissions

New permission module `documents` for company rows; project rows in module `projects`. ✓ = granted by default; all rows are company-editable (T-30).

| Permission                                                        | Scope   | CA  | HD  | HM  | PM  | SO  | SE  | SV  | FM  | IN  | WK  | CL  | CO  | AU  |
| ----------------------------------------------------------------- | ------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `documents.view` (company library)                                | company | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | —   | —   | ✓   |
| `documents.manage` (company library)                              | company | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   |
| `documents.settings.manage` (categories)                          | company | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   |
| `documents.restore` (deleted documents, both libraries)           | company | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   |
| `projects.documents.view`                                         | project | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   |
| `projects.documents.upload` (add; update own)                     | project | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | —   | —   | —   | —   | ✓   | —   |
| `projects.documents.manage` (edit all, folders, restrict, delete) | project | ✓   | ✓   | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   |

CA Company Administrator, HD HSE Director, HM HSE Manager, PM Project Manager, SO Safety Officer, SE Site Engineer, SV Supervisor, FM Foreman, IN Inspector, WK Worker, CL Client, CO Consultant, AU Auditor. The Project Manager holds everything a Safety Officer or Consultant holds, so T-46 lets them add both.

## Data model introduced

| Table               | Purpose                                                                                       | Spec   |
| ------------------- | --------------------------------------------------------------------------------------------- | ------ |
| `document`          | Number, title, category, folder, tags, access, current version, deleted columns, `search_key` | PLT-43 |
| `document_version`  | One uploaded file: version number, file, change note, author                                  | US-111 |
| `document_category` | Company list (English, Arabic), active / retired, seed key                                    | US-076 |
| `document_folder`   | Folder of a library: parent, name, position                                                   | US-076 |
| `document_access`   | A role or a person who may see a restricted document                                          | US-112 |
| `document_follower` | Who follows a document                                                                        | US-111 |
| `company_counter`   | Record numbers per company (T-157)                                                            | PLT-43 |
| `saved_filter`      | A user's named filters for one list                                                           | US-081 |

Plus: `search_key` on seven existing tables (T-159), refreshed keys elsewhere, seven permissions and their default rows, the counter `document` (`DOC`), the file category `document_file`, and the history triggers of PLT-43.

## API introduced

All under `/api/v1`, standard envelope, company subdomain. `L` stands for `/documents` (company library) or `/projects/{projectId}/documents`.

| Method & path                                                                                     | Permission (scope)                          | Story          |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------- |
| `GET`, `POST L`; `GET`, `PATCH L/{id}`                                                            | `.view` / `.upload` or `.manage`            | US-075, US-076 |
| `GET L/{id}/versions/{versionId}/content` (`?download=true`)                                      | `documentAccess.view`                       | US-077, US-078 |
| `POST L/{id}/versions`; `PUT`, `DELETE L/{id}/follow`                                             | `documentAccess.update` / `.view`           | US-111         |
| `PUT L/{id}/access`; `GET L/{id}/access/options`; `DELETE L/{id}`                                 | `.manage`                                   | US-112         |
| `GET /documents/deleted`; `POST /documents/{id}/restore`                                          | `documents.restore`                         | US-112         |
| `GET`, `POST L/folders`; `PATCH`, `DELETE L/folders/{folderId}`                                   | `.view` / `.manage`                         | US-076         |
| `GET`, `POST /document-settings/categories`; `PATCH …/{id}`; `POST …/{id}/retire`, `…/reactivate` | `documents.settings.manage`                 | US-076         |
| `POST L/move`; `GET L/{id}/downloads`                                                             | `.manage`                                   | US-076, US-078 |
| `GET /search?q=&type=&project=&…`                                                                 | signed in; each source applies its own rule | US-079, US-080 |
| `GET`, `POST /me/saved-filters`; `PATCH`, `DELETE …/{id}`                                         | signed in, own rows                         | US-081         |

New error codes: `DOCUMENT_LOCKED`, `DOCUMENT_NUMBER_TAKEN`, `DOCUMENT_CATEGORY_INACTIVE`, `DOCUMENT_CATEGORY_LIMIT`, `DOCUMENT_FOLDER_LIMIT`, `DOCUMENT_FOLDER_NOT_EMPTY`, `DOCUMENT_VERSION_LIMIT`, `DOCUMENT_SAME_FILE`, `DOCUMENT_RECOVERY_ENDED`, `SAVED_FILTER_LIMIT`, `SAVED_FILTER_NAME_TAKEN`. Uploads also use the existing file and storage errors.

## Screens introduced

| Screen                                                         | Route                                              | Story           |
| -------------------------------------------------------------- | -------------------------------------------------- | --------------- |
| **Company documents** list and document page                   | `<slug>/documents`, `…/documents/{id}`             | US-075 – US-078 |
| Project **Documents** tab and document page                    | `<slug>/projects/{id}/documents`, `…/{documentId}` | US-075 – US-078 |
| **Deleted documents**                                          | `<slug>/documents/deleted`                         | US-112          |
| **Document categories** settings                               | `<slug>/settings/documents`                        | US-076          |
| **Search** in the header, and the results page                 | every page; `<slug>/search`                        | US-079, US-080  |
| **Filters** panel and **Saved filters** menu on the main lists | the lists named in US-080                          | US-080, US-081  |

At 375 px the header's first row is full, so the search button goes in its second row, beside the language switcher.

## Definition of Done

- Every acceptance criterion in the eleven specs passes, with the four **Doc 29** rules as integration tests.
- **Regression**: existing tests pass unchanged, except search tests whose expected result is now better Arabic matching; each such change is listed in the implementation notes.
- **Search visibility test**: for each of the 13 roles and each of the twelve types, the results of global search equal the module's own list. A hidden record appears in no result, "more" mark or count.
- **Arabic tests**: hamza and alef forms, ta marbuta, diacritics, Arabic-Indic digits, two words in any order, and a 100-character Arabic search on every list.
- **Restriction tests**: a restricted document is absent from lists, counts, search, timeline, notifications and direct file addresses.
- **Recovery tests**: file still readable after 31 days in the deleted list; restored with every version; removed after the recovery period while the record stays.
- **File tests**: each allowed type; renamed files, macros, plain ZIP and an oversized file are refused.
- **Migration tests**: search keys of existing rows equal `normalizeSearchText` of the same text; categories added once per company.
- **Speed**: with 20,000 workers, 10,000 records of each main type and 50 projects in one company, global search answers in under 1 second on the local runtime. The measured figure goes in the implementation notes.
- Permission matrix test extended with the seven permissions; read-only route review lists every new write; job list includes `documents.purge`.
- Browser check in **Arabic and English at 375 px** and at desktop width, demo company: upload three files, one of them refused; preview a PDF; add a version and open the old one; restrict a document and check as another user; delete and restore; search by number, by an Arabic name spelled differently and by two words; filter, save the filter, make it the default.
- `npm run check` passes; migrations apply to a fresh local D1 and on top of the Sprint 16 data.
- `03_DATABASE.md`, `04_API.md` and the READMEs of the new and changed modules are updated.

## Implementation notes

### Refinements made during implementation (for acceptance)

| Item                                          | As built                                                                                                                                      | Why                                                  |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Folder with filters (US-080)                  | The folder is ignored while a filter or search is active; results name their folder                                                           | Otherwise a search misses documents one level away.  |
| Uploader and date filters (US-080)            | Those of the current version                                                                                                                  | It is what the list shows.                           |
| Restricted documents on the timeline (US-112) | Their entries are hidden from everyone, managers included                                                                                     | A project timeline has one content per project.      |
| Deleted documents (US-112)                    | A write answers 409 only to people who could change the document before, others get 404                                                       | A 409 would reveal it.                               |
| Statuses in search (US-080)                   | Rejected and cancelled permits count as ended. Equipment and workforce have no status, date or person filter; the page names what is left out | The records have no such field.                      |
| Person of a drill                             | The coordinator                                                                                                                               | A drill has no single author.                        |
| Risk assessment by number                     | The current revision, else the retired one, else the last                                                                                     | One number has many revisions.                       |
| Archived workforce                            | Never in global search                                                                                                                        | The directory hides them too.                        |
| Opening a list (US-081)                       | Address first, then the default filter, then what was used in this tab                                                                        | A link must always give the same result.             |
| Filter changes                                | Replace the address, without a new history entry                                                                                              | Back leaves the list instead of undoing each filter. |
| Default filter slow to load                   | The list waits up to 2 seconds, then opens without it                                                                                         | A list must not hang on it.                          |

### Added beyond the specs

- Routes: `GET L/options`, `GET L/{id}/access/options`, `GET /search/options`.
- Error code `DOCUMENT_LIMIT`.
- **Load more** on safety events, permits, risk assessments and toolbox talks, which stopped at 50 records without saying so.
- The shared form dialog fits its content on desktop; it always filled the height of the window. This changes the look of existing forms.

### Changed existing tests

No search test needed a new expectation. Five test files list permissions, routes or jobs and gained the new entries.

### Known gaps

- **Lint was not run** (`packages/config-eslint` is still missing) and `scripts/check-web-i18n.mjs` doesn't exist; key parity is now a web test, and the keys used by the screens were checked with a script.
- **Not checked in the browser** (covered by integration tests): a restricted document as a person who may not see it (the known demo accounts are both document managers), following and its notification, using an old version again, folders, moving, editing and retiring categories, uploading Word and Excel, the PDF button on a real phone, and search while offline.
- **For PO review**: the Arabic texts of the new screens and of the ten categories.
- **Found, not changed** (Sprint 16): the timeline entry for changed spill details has no event number ("changed the spill details of .").
- **Local demo data added by the check** on RMX-02: documents RMX-02-DOC-0001 (two versions, restricted) and RMX-02-DOC-0002 (deleted and restored).

### Verification

- API **477 tests** in 36 files, web **69 tests**, all passing. Type checks pass for the API, the web app, the service worker and shared; both production builds succeed.
- Migrations applied to the Sprint 16 demo data and to a new local database with `wrangler d1 migrations apply`.
- **Speed**, local runtime, 20,000 workers, 10,000 records of each of the ten other record types, 50 projects: global search over all types takes **about 80 – 105 ms** for a Company Administrator and 40 – 47 ms for a Safety Officer (six runs per query: common words, two words, Arabic, a number, no match). One type takes 10 – 19 ms, the project lists with a search 10 – 28 ms. The target was 1 second.
- Browser, demo company, Company Administrator. English on desktop: upload of a PDF and an image, preview, a second version and the old one, restricting, search panel, results page, a saved default filter, and every moved list with its existing links. Arabic at 375 px: library, document page, search with another spelling; Arabic on desktop: categories, company library, deleting, restoring, timeline. English at 375 px: header, two words in another order, and a text file renamed to `.pdf`, refused.
- Found and fixed in the browser check: the search button pushed the logo out of the phone header, a double scrollbar in the upload dialog, the missing-access message out of sight, a reversed date and file size in Arabic.
