# PLT-45 — Reporting Engine: Definitions, Runs, Layout, PDF Spike

| Field    | Value                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Platform enabler (Doc 30 — Epic 15: Dashboard & Reports)                                                                  |
| Priority | Must                                                                                                                      |
| Status   | Approved                                                                                                                  |
| Sources  | Doc 30 (all); Doc 03 §14; Master Rules §7 and "Reports"; ADR-001; risk R-6; D-22; Q-33, Q-34; T-164 – T-170, T-173, T-174 |

## Business Goal

Every report looks the same, follows the same access rules, and can be trusted a year later.

## User Story

As an **HSE Manager**, I want all reports to work the same way, so that I can prepare the monthly review without formatting anything.

## Description

### PDF spike (first task, T-167)

Results: [PDF_SPIKE_RESULTS.md](PDF_SPIKE_RESULTS.md).

One sample report, with invented data, is rendered in Arabic and English through Cloudflare Browser Run. It passes when all of these are true:

1. Arabic letters join correctly, and lines mixing Arabic, English, numbers and `RMX-02-PTW-0014` read in the right order.
2. IBM Plex Sans and IBM Plex Sans Arabic are embedded; text can be selected and copied.
3. Table headers repeat on each page; rows aren't cut in half; page numbers are right.
4. 1,000 rows take less than 30 seconds, and the file is under 10 MB.
5. The page can't load anything from the network.
6. A developer can produce a PDF on their own computer, or there is a documented way to work without it. (Cloudflare's guides disagree on whether this works without a connection to Cloudflare.)
7. Price and limits are confirmed for the plan the PO intends to use (O-348).

The sample goes to the PO (O-330). **If a criterion fails:** the fallback is the same HTML opened as a **print page**, where the user chooses "Save as PDF". It has the same content, but no stored PDF. That changes US-069, so the PO decides first.

### Report definitions (T-164)

A module registers in its `index.ts`:

| Part          | Meaning                                                                      |
| ------------- | ---------------------------------------------------------------------------- |
| `key`         | One of the keys in the overview                                              |
| `scope`       | `projects` (one, several or all), `company`, or `record`                     |
| `permissions` | The module permission needed beside `.reports.create`                        |
| `filters`     | A schema; the same field names as the module's list where they mean the same |
| `count`       | Number of table rows for a viewer and filters                                |
| `build`       | Viewer, filters, language → report document                                  |
| `formats`     | `pdf`, `xlsx`                                                                |

A **report document** is a title, the filters in words, and blocks: `figures` (label and number), `table` (typed columns: text, number, percent, date, reference, status), `chart` (T-172), `text`. The engine knows blocks, not modules.

Tables are read in pages of 1,000 rows by id, never all at once with `OFFSET`.

### Project scope

A report covers the projects chosen, or all where the person holds **both** `projects.reports.create` and the module's permission. Projects where one is missing aren't offered. The document lists the projects it covers, so a reader never takes a part for the whole.

### Runs (T-169, T-170)

`queued` → `building` → `ready` or `failed`.

1. `POST /report-runs` checks access, filters, row count and limits, stores the run and queues it.
2. The consumer reads the permissions again (T-165). A project that is no longer allowed makes the run **fail** with "Your access changed"; it isn't quietly left out.
3. The file is stored with its checksum, then the run becomes `ready` in one step. A repeated message for a `ready` run does nothing.
4. An unexpected error is tried again twice, then the run is `failed`.
5. `reports.recover` (every 15 minutes) re-queues runs waiting for more than 5 minutes and fails runs older than 1 hour.
6. `reports.purge` (daily, before `files.purge`) removes files older than 12 months and sets `file_removed_at` (O-341).

### Layout (O-330)

| Place   | Content                                                                                         |
| ------- | ----------------------------------------------------------------------------------------------- |
| Header  | Company logo (or name when there is none), report title, project code and name or "12 projects" |
| Filters | Period with both dates, then each filter in words. "No other filters" when there is none        |
| Body    | Figures, charts, tables                                                                         |
| Footer  | Every page: "Made by {name}, {date and time} ({time zone})", report reference, "Page 2 of 9"    |

A4, portrait; tables with more than 7 columns in landscape. Dates Gregorian, digits Western (O-10). In Arabic the whole page runs right to left. Colours are readable in black and white. Company names and record texts stay in the language they were written in.

The **reference** is the first 8 characters of the run id, so a printed page can be traced to its run.

### My reports

The person's own runs of the last 12 months: report, projects, period, format, made on, state. Actions: **Download**, **Make again** (opens the report with the same filters).

## Actors

Holders of `projects.reports.create` or `reports.workforce.create`; the queue consumer; the two jobs.

## Preconditions

- Migration applied, permissions seeded, spike passed.

## User Flow

1. Reports → Safety event summary → Last month, 3 projects → the preview appears.
2. **PDF** → "Preparing…" → **Download**. Next month: My reports → the same file.

## Functional Requirements

The system shall:

1. Build preview, PDF and Excel from one report document (T-166).
2. Apply the module's own visibility condition in SQL for every row and figure.
3. Use the language of the person asking (D-22), fixed when the run is made.
4. Refuse a report above the row limit before queuing it, with the number of rows.
5. Never change or rebuild a finished run.
6. Escape every value written into HTML. The renderer runs without scripts and without network access.
7. Check access again at every download (O-342).
8. Log a failure without filter texts or record contents.

## Validation Rules

- Period: both dates, first ≤ last, up to 366 days.
- Up to 50 chosen projects, or "all".
- 50 runs per person per day in the company time zone; 3 not finished at a time.

## Permission Rules

| Report                       | Needs                                                           |
| ---------------------------- | --------------------------------------------------------------- |
| Project reports and exports  | `projects.reports.create` and the module's `.view`, per project |
| Workforce, company equipment | `reports.workforce.create` and the module's company permission  |
| One record (PDF)             | `projects.reports.create` and whatever opening the record needs |

Reporters and participants who see single records without the module's `.view` can't make reports.

## Database Impact

`report_run`: `company_id`, `user_id`, `report_key`, `format`, `language`, `filters` (JSON), `date_from`, `date_to`, `project_ids` (JSON, null for company reports), `record_id`, `state`, `attempts`, `row_count`, `file_id`, `checksum`, `error_code`, `file_removed_at`, `created_at`, `started_at`, `finished_at`. Index (`user_id`, `created_at`) and (`state`, `created_at`). A trigger refuses changes to a finished run, except `file_removed_at`.

New file category `report_file`: PDF and Excel, up to 25 MB, private, module-served, exempt from the quota (O-343).

## API Requirements

`GET /reports`, `GET /reports/{key}/preview`, `POST /report-runs`, `GET /report-runs`, `GET /report-runs/{runId}`, `GET /report-runs/{runId}/content`. `POST /report-runs` accepts an idempotency key and is on the read-only allow-list (O-345).

## UI Requirements

- The Reports page groups reports by module and lists only what this person may make. The **Reports** link is hidden when there are none.
- While a run is prepared, the page asks for its state every 2 seconds, then more slowly. The person may leave.
- States are shown in words, with an icon.

## Error Handling

| Case                        | Response                                                            |
| --------------------------- | ------------------------------------------------------------------- |
| Too many rows               | `422 REPORT_TOO_LARGE` with the count and the limit                 |
| 51st run today, 4th at once | `429 REPORT_LIMIT`                                                  |
| Not finished                | `409 REPORT_NOT_READY`                                              |
| File removed                | `410 REPORT_FILE_REMOVED`, with **Make again**                      |
| Someone else's run          | `404`                                                               |
| Access lost                 | `403`, "You no longer have access to every project in this report." |
| Building fails              | Run `failed`: "The report couldn't be made. Try again."             |

## Notifications

`report.ready` and `report.failed`, to the person who asked, in the app (O-347). They open the run.

## Audit Requirements

`report.created` (key, filters, projects, format), `report.downloaded`, `report.file_removed`. Previews aren't recorded.

## Acceptance Criteria

- The four Doc 30 rules hold for every report in the overview.
- A new report needs one definition in its module and no change to the engine.
- A record changed after a run finished doesn't change the file.
- A company in read-only mode can make and download a report.

## Test Scenarios

- **Positive:** one, several and all projects; both languages; a repeated queue message; a lost message recovered; a file after 12 months.
- **Negative:** access lost while waiting; access lost before download; `<script>` in a title; an unknown filter; the row limit exactly and one above; another company's run id.

## Future Improvements

Scheduled reports by email (Q-34); a company's own colours; sharing a report inside the app; Hijri dates (Q-30).
