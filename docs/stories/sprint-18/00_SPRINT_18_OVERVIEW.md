# Sprint 18 — Dashboards & Reports

**Status: DONE — accepted by the Product Owner on 2026-12-31 (D-86).** The PDF test at Cloudflare is made at the first deployment. Approved by the Product Owner on 2026-12-31 (D-83), including technical decisions T-164 to T-174 and the proposed answers to open points O-328 to O-351 (D-84). O-330 answers **Q-33** (report look) and O-331 answers **Q-34** (scheduled reports).

## Goal

"A good dashboard informs users. A good report supports decisions" (Doc 30). The home screen answers one question: "What needs my attention today?" (Doc 05 §5).

**Dashboards**

- the **home screen** shows each user their own work for today, and managers their projects side by side (US-064);
- each **project** opens on its own dashboard (US-065, which also delivers US-023).

**Reports** (Doc 30 flow: Apply Filters → Generate Report → Export PDF / Excel)

- inspections (US-066), permits (US-067), safety events (US-068), actions (US-113), workforce and risk assessments (US-114);
- as a **PDF** with the company's logo (US-069) or an **Excel** file (US-070), in Arabic or English.

## Scope

| ID     | Title                                                  | Type             | Spec                                       |
| ------ | ------------------------------------------------------ | ---------------- | ------------------------------------------ |
| PLT-45 | Reporting engine: definitions, runs, layout, PDF spike | Platform enabler | [PLT-45](PLT-45-reporting-engine.md)       |
| PLT-46 | Dashboard engine: tiles, counts, charts                | Platform enabler | [PLT-46](PLT-46-dashboard-engine.md)       |
| US-064 | Dashboard overview: my day, and my projects            | User story       | [US-064](US-064-dashboard-overview.md)     |
| US-065 | Project dashboard (delivers US-023)                    | User story       | [US-065](US-065-project-dashboard.md)      |
| US-066 | Inspection reports                                     | User story       | [US-066](US-066-inspection-reports.md)     |
| US-067 | Permit reports                                         | User story       | [US-067](US-067-permit-reports.md)         |
| US-068 | Safety event reports                                   | User story       | [US-068](US-068-safety-event-reports.md)   |
| US-069 | Export PDF                                             | User story       | [US-069](US-069-export-pdf.md)             |
| US-070 | Export Excel, also from the main lists                 | User story       | [US-070](US-070-export-excel.md)           |
| US-113 | Action reports                                         | User story (new) | [US-113](US-113-action-reports.md)         |
| US-114 | Workforce and risk assessment reports                  | User story (new) | [US-114](US-114-workforce-risk-reports.md) |

**Nine user stories and two enablers.** The dashboards don't depend on the reports, so the build can stop cleanly after either half (O-329).

**Out of scope:**

- AI analytics, predictive dashboards, Power BI, a custom report builder (Doc 30 "Out of Scope").
- **Scheduled** reports and sending reports by email (O-331).
- Injury frequency rates (LTIFR, TRIR): the platform doesn't record hours worked (O-338).
- Summary reports for toolbox talks, PPE, equipment, environment and emergency. Their registers can be exported to Excel, except PPE (US-070).
- PDFs of emergency plans, drills, responses and the equipment log book. The plan page still prints from the browser.
- Exporting an archived project as one bundle (US-018, "Future").
- A dashboard for the System Owner. Choosing or moving tiles. Saved filters on the dashboard.
- Calendar and activity center (Sprint 19).

**Known gaps in the workspace:** `packages/config-eslint`, `scripts/check-web-i18n.mjs` and the `.claude/commands/` files are still missing, so lint can't run. This sprint doesn't restore them unless the PO asks.

## Decisions applied

D-14 and D-21 (Arabic and English), **D-22 (reports in the language of the person generating them)**, D-18 and D-30 (read-only mode is "view and export only"), D-28 (plan storage). O-10 (Western digits), O-45 (company-wide roles), O-61 (in-app only). T-24 (read-only allow-list), T-32 (permissions read per request), T-35 (module boundaries), T-41 (access checked when opened), T-46 ("no more than you hold"), T-49 (module-served files), T-158 (registered sources, no central copy), T-162 (filters in the address). See [PO_DECISIONS.md](../../architecture/PO_DECISIONS.md).

The four Doc 30 rules are acceptance criteria:

1. Dashboard data respects user permissions.
2. Reports include only accessible records.
3. Exported reports match the applied filters.
4. Historical reports remain available.

### Reused from earlier sprints

| Earlier piece                                   | Used here as                                    |
| ----------------------------------------------- | ----------------------------------------------- |
| `counts` of each module (Sprints 8 – 16)        | The numbers on the tiles                        |
| List visibility conditions of each module       | The access rule of every tile, chart and report |
| `SearchViewer` and `acrossProjects` (Sprint 17) | One question over all projects of a reader      |
| `useListFilters` and saved filters (Sprint 17)  | Report filters, and opening a list from a tile  |
| JOBS queue, job runner (Sprints 2, 4)           | Building files in the background                |
| File storage service (Sprint 3)                 | Keeping finished reports                        |
| Company logo, name and time zone (Sprint 3)     | The report header                               |

### Found while reading the code

- The **queue consumer** in `apps/api/src/index.ts` passes every message to the email sender. It needs to choose by message type before a second job type can exist (T-169).
- The API Worker has **no `nodejs_compat` flag**; the PDF library needs it (T-167).
- The home page is marked as a **placeholder until US-064**. It holds about 30 links, which must stay reachable.
- The counts work for **one project at a time**. The company view needs them across projects in one question (T-171).
- There is **no route for exports in the read-only allow-list** yet, although PLT-11 reserves one.

## Technical decisions (approved, D-83)

| ID    | Decision                                                                                                                                                                                                                                                                | Why                                                                                                                                              |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| T-164 | **One reporting engine** (`platform/reporting`) with registered definitions. A module registers a report: its key, filter schema, and a function that returns a **report document** (blocks: figures, table, chart, text). A new `report` module holds runs and routes. | Master Rules §7: "All reports must use one reporting engine". Same pattern as search (T-158).                                                    |
| T-165 | Every report query uses **the module's own list condition**, for the person asking. Permissions are read **again when the file is built**, not taken from the request.                                                                                                  | Doc 30 rule 2. Access can change while a report waits.                                                                                           |
| T-166 | The preview, the PDF and the Excel file are made from **the same report document**. No exporter runs its own query.                                                                                                                                                     | Doc 30 rule 3: a file can't differ from the filters it names.                                                                                    |
| T-167 | **PDF: HTML rendered by a real browser, Cloudflare Browser Run** (formerly Browser Rendering), behind an interface `PdfRenderer`. **The build starts with a spike**; its pass criteria and fallback are in PLT-45.                                                      | A browser shapes and orders Arabic correctly. The JavaScript PDF libraries examined shape letters but don't order mixed Arabic and English text. |
| T-168 | **Excel: a small writer of our own** (XML parts in a ZIP, compressed with the runtime's `CompressionStream`). Text cells are always written as text, never as formulas.                                                                                                 | We need tables, widths, dates and right-to-left sheets only. A text starting with `=` must not run in Excel.                                     |
| T-169 | Files are built **in the queue**: message `report.generate` with the run id only. The consumer chooses by message type. Building is safe to repeat; a 15-minute job `reports.recover` re-sends lost runs and fails runs that are stuck.                                 | ADR-001 and risk R-6. Same recovery idea as emails.                                                                                              |
| T-170 | A **run** (`report_run`) keeps the report key, filters, resolved dates, project ids, language, totals and the finished file with its checksum. A finished run never changes and is never built again.                                                                   | Doc 30 rule 4: last month's report must show last month's numbers.                                                                               |
| T-171 | **One dashboard engine** (`platform/dashboard`) with registered sources. Each module gives its figures **grouped by project** with the same conditions as its list. The engine sends all statements in one D1 `batch`. Existing `counts` move to the shared conditions. | A tile and the list behind it must never disagree. One round trip.                                                                               |
| T-172 | **No chart library.** Two chart forms, bars and columns, drawn as SVG by one function in `packages/shared`, used on screen and in the PDF. Every chart has a table with the same numbers.                                                                               | Doc 05 §5 asks for few charts. One drawing gives the same chart in both places.                                                                  |
| T-173 | Report texts live in `packages/shared/src/reports/` in both languages, because the API writes the files. Status and type names have **one source** used by the web app too; a test compares them.                                                                       | D-22. The web translation files aren't part of the API.                                                                                          |
| T-174 | Months and days are cut in the **company time zone**. The API computes the boundaries and passes them to SQL as instants.                                                                                                                                               | An event at 01:00 on 1 March in Riyadh is still February in UTC.                                                                                 |

## Open points (accepted, D-84)

| ID    | Question                                                                                                                                     | Proposed answer                                                                                                                                                                                                                                                                                                        |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O-328 | Doc 14 lists the project dashboard twice (US-023, US-065), and has no story for the action, workforce and risk assessment reports of Doc 30. | **US-065 delivers US-023.** Add **US-113** (actions) and **US-114** (workforce, risk assessments).                                                                                                                                                                                                                     |
| O-329 | Is it too big for one sprint?                                                                                                                | **Keep one sprint** (nine stories). If the PO prefers two deliveries: dashboards first, then reports.                                                                                                                                                                                                                  |
| O-330 | **Q-33**: how should a PDF look? **PO to confirm.**                                                                                          | No template was supplied, so one plain layout for all: company logo and name, title, project, period and filters on top; figures, charts, table; a footer with who, when and page numbers. A4. Details in PLT-45. A sample in both languages comes out of the spike for the PO to see before the reports are built.    |
| O-331 | **Q-34**: scheduled reports (Docs 10, 11, 13) in Phase 1? **PO to confirm.**                                                                 | **Later, not in this sprint.** A schedule needs email delivery of attachments, and rules for what happens when the owner leaves or loses access. Saved filters with "Last month" make the monthly report three taps.                                                                                                   |
| O-332 | What does everyone see on the home screen?                                                                                                   | **My day**: only things waiting for this person, most urgent first. A person with nothing waiting sees "Nothing needs your attention". Links to the modules stay below. Details in US-064.                                                                                                                             |
| O-333 | Who sees projects side by side?                                                                                                              | Holders of `dashboard.company.view`, for **the projects they may view**. A project manager with three projects sees three.                                                                                                                                                                                             |
| O-334 | How many charts?                                                                                                                             | At most **two per dashboard** and **three per report**. Everything else is a number that opens its list.                                                                                                                                                                                                               |
| O-335 | Which reports?                                                                                                                               | The **fourteen** in the table below. They cover the lists in Docs 09 – 13. "Workforce by company" is by employer; "Training status" is part of certification status.                                                                                                                                                   |
| O-336 | Which periods?                                                                                                                               | Today, last 7 days, last 30 days, this month, and new **last month**, **this year**, or two dates; up to **366 days**. Default: last month until the 7th, then this month. "Last month" and "this year" are added to the filters of every list.                                                                        |
| O-337 | "Inspector performance" and "actions by owner" name people. **PO to confirm.**                                                               | Yes, but only for readers with the module's `.manage` permission in that project. Others get the report without that table. They show counts and punctuality, not a ranking or a score.                                                                                                                                |
| O-338 | Injury rates?                                                                                                                                | **No.** LTIFR and TRIR need hours worked, which nobody records. The event report shows counts. A monthly hours entry per project could be a later story.                                                                                                                                                               |
| O-339 | Medical and injury data?                                                                                                                     | **Never in a report or dashboard**: no injured person's name, injury, treatment, witness or medical file. The number of expired medicals appears only for holders of `workforce.personal.view`.                                                                                                                        |
| O-340 | Limits on size?                                                                                                                              | PDF: up to **1,000 table rows**. Excel: up to **20,000**. Above that the page says how many rows there are and asks to narrow the filters. Nothing is cut silently.                                                                                                                                                    |
| O-341 | How long are finished reports kept? **PO to confirm.**                                                                                       | **12 months**, in **My reports**. Then the file is removed and the entry stays, marked "File removed". A report worth keeping longer can be uploaded to Documents.                                                                                                                                                     |
| O-342 | Who can open a finished report?                                                                                                              | **Only the person who made it**, and only while they still have the permission and may view every project in it. To share, they download it.                                                                                                                                                                           |
| O-343 | Do finished reports count against the plan's storage?                                                                                        | **No**, otherwise a company with full storage couldn't export its own data. In exchange: at most **50 runs per person per day** and 3 at a time.                                                                                                                                                                       |
| O-344 | New permissions and defaults? **PO to confirm.**                                                                                             | Three, in the table below. Doc 07 §5 names "Export Reports". A report also needs the module's own view permission. The Client has no report permission by default; companies can switch it on.                                                                                                                         |
| O-345 | Read-only companies?                                                                                                                         | They **can make and download reports**. D-18 says "view and export only".                                                                                                                                                                                                                                              |
| O-346 | CSV (Doc 03 §14)?                                                                                                                            | **No.** Excel opens the file we make; CSV damages Arabic in Excel on some computers.                                                                                                                                                                                                                                   |
| O-347 | Who is told when a report is ready?                                                                                                          | The person who asked, in the app. Finished while the page is still open: no notification, the button changes to Download.                                                                                                                                                                                              |
| O-348 | The PDF service. **PO to confirm: it needs the paid Workers plan at real volumes.**                                                          | Cloudflare Browser Run: the report's text is processed in a browser at Cloudflare, where the database already is. Published prices when this was written: 10 browser hours a month included in Workers Paid, then USD 0.09 per hour. Checked again in the spike. It is part of the open data-protection question Q-05. |
| O-349 | A PDF of a **single record**?                                                                                                                | Yes, for the three that people hand over: an **inspection**, a **safety event** (without sensitive parts) and a **permit**. The button is on the record's page. Drafts have none.                                                                                                                                      |
| O-350 | How fresh are the numbers?                                                                                                                   | Read live when the page opens, with the time shown and a **Refresh** button. The page refreshes by itself on return after 5 minutes. No stored copies.                                                                                                                                                                 |
| O-351 | Offline?                                                                                                                                     | Dashboards and reports are **online only**. Offline, the home screen still shows its links and the offline functions, with "Numbers need a connection".                                                                                                                                                                |

### The reports (O-335)

| Key                         | Report                           | Story  | Covers in the Product Book                                                             |
| --------------------------- | -------------------------------- | ------ | -------------------------------------------------------------------------------------- |
| `inspections.summary`       | Inspection summary               | US-066 | Doc 10 §17: summary, completion rate, trend, inspector performance                     |
| `inspections.findings`      | Findings                         | US-066 | Doc 10 §17: failed items, findings by category, by project                             |
| `inspections.record`        | One inspection (PDF)             | US-066 | Doc 10 "Produce inspection reports"                                                    |
| `permits.summary`           | Permit summary                   | US-067 | Doc 12 §15: summary, type distribution, project statistics, approval performance       |
| `permits.register`          | Permit register                  | US-067 | Doc 12 §15: active register, expired permits                                           |
| `permits.record`            | One permit (PDF)                 | US-067 | —                                                                                      |
| `safety_events.summary`     | Safety event summary             | US-068 | Doc 11 §16: all seven; Doc 08 §16 safety performance by project                        |
| `safety_events.register`    | Safety event register            | US-068 | Doc 11 §16: event summary                                                              |
| `safety_events.record`      | One safety event (PDF)           | US-068 | —                                                                                      |
| `actions.summary`           | Action performance               | US-113 | Doc 13 §15: by project, owner and source, completion performance, average closure time |
| `actions.register`          | Action register                  | US-113 | Doc 13 §15: open, closed, overdue                                                      |
| `workforce.summary`         | Workforce summary                | US-114 | Doc 09 §16: summary, by project, by company, distribution                              |
| `workforce.compliance`      | Certification and medical status | US-114 | Doc 09 §16: certification, training, medical status                                    |
| `risk_assessments.register` | Risk assessment register         | US-114 | Doc 30: risk assessment reports                                                        |

Doc 08 §16 also asks for active and completed projects and user distribution. The projects list shows the first two and US-070 exports it; user distribution stays on the users page.

## Proposed default permissions

New permission modules `dashboard` and `reports` for company rows; the project row is in module `projects`. ✓ = granted by default; all rows are company-editable (T-30).

| Permission                                                     | Scope   | CA  | HD  | HM  | PM  | SO  | SE  | SV  | FM  | IN  | WK  | CL  | CO  | AU  |
| -------------------------------------------------------------- | ------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `dashboard.company.view` (projects side by side)               | company | ✓   | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | ✓   |
| `reports.workforce.create` (company-wide people and equipment) | company | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | —   | —   | —   | —   | —   |
| `projects.reports.create` (reports and exports of a project)   | project | ✓   | ✓   | ✓   | ✓   | ✓   | ✓   | —   | —   | —   | —   | —   | ✓   | ✓   |

CA Company Administrator, HD HSE Director, HM HSE Manager, PM Project Manager, SO Safety Officer, SE Site Engineer, SV Supervisor, FM Foreman, IN Inspector, WK Worker, CL Client, CO Consultant, AU Auditor. The Project Manager holds the project permission, so T-46 lets them add the four other roles that have it. "My day" and the project dashboard need **no** permission: each tile follows its module.

## Data model introduced

| Table        | Purpose                                                                                                                                                   | Spec   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `report_run` | One requested file: report key, format, language, filters, resolved dates, project ids, state, row count, file, checksum, error, times, `file_removed_at` | PLT-45 |

Plus: three permissions and their default rows, the file category `report_file` (exempt from the quota, served by its module only), a trigger that protects finished runs, and indexes for the monthly figures where the speed test shows a need.

## API introduced

All under `/api/v1`, standard envelope, company subdomain.

| Method & path                                  | Permission (scope)                          | Story                           |
| ---------------------------------------------- | ------------------------------------------- | ------------------------------- |
| `GET /dashboard/me`                            | signed in; each source applies its own rule | US-064                          |
| `GET /dashboard/company`                       | `dashboard.company.view`                    | US-064                          |
| `GET /projects/{id}/dashboard`                 | `projects.view`; each tile its module's     | US-065                          |
| `GET /reports`                                 | signed in: the reports this person may make | PLT-45                          |
| `GET /reports/{key}/preview?…`                 | the report's permissions                    | US-066 – US-068, US-113, US-114 |
| `POST /report-runs`                            | the report's permissions                    | US-069, US-070                  |
| `GET /report-runs`; `GET /report-runs/{runId}` | signed in, own runs                         | PLT-45                          |
| `GET /report-runs/{runId}/content`             | own run, access checked again (O-342)       | US-069, US-070                  |

New error codes: `REPORT_TOO_LARGE`, `REPORT_LIMIT`, `REPORT_NOT_READY`, `REPORT_FILE_REMOVED`, `REPORT_RECORD_DRAFT`.

## Screens introduced

| Screen                                                  | Route                               | Story                           |
| ------------------------------------------------------- | ----------------------------------- | ------------------------------- |
| **Home**: My day, and links                             | `<slug>/`                           | US-064                          |
| **Projects overview**                                   | `<slug>/overview`                   | US-064                          |
| Project **Dashboard** tab (first); **Details** tab      | `…/projects/{id}`, `…/{id}/details` | US-065                          |
| **Reports**: list, and one page per report              | `<slug>/reports`, `…/reports/{key}` | US-066 – US-068, US-113, US-114 |
| **My reports**                                          | `<slug>/reports/runs`               | PLT-45                          |
| **Export** button on the main lists; **PDF** on records | the pages named in US-069, US-070   | US-069, US-070                  |

## Build order

1. **PDF spike** (PLT-45): sample in Arabic and English → the PO sees it. If it fails, stop and ask.
2. PLT-46, US-065, US-064.
3. PLT-45 engine, US-070, US-069.
4. US-066, US-113, US-068, US-067, US-114.

## Definition of Done

- Every acceptance criterion in the eleven specs passes, with the four **Doc 30** rules as integration tests.
- **Regression**: existing tests pass unchanged, except those that list permissions, routes or jobs.
- **Agreement test**: for each of the 13 roles, every tile equals the total of the list it opens, and every report total equals the list with the same filters.
- **Access tests**: a run whose owner loses a permission before it is built, and before it is downloaded; another person's run; another company's run.
- **Sensitive data test**: a fixture with known injury, witness and medical texts; none appears in any preview, PDF source or Excel file.
- **Time zone tests**: month boundaries for `Asia/Riyadh`, and for a time zone with daylight saving.
- **Excel tests**: the file opens and holds the same rows as the preview; text starting with `=`, `+`, `-`, `@`; 20,000 rows; Arabic sheet runs right to left. Checked once in Excel by hand.
- **PDF tests**: the HTML is tested in the API; the real renderer is checked by hand in both languages.
- **Speed** on the Sprint 17 data (50 projects, 10,000 records of each main type), local runtime: each dashboard under 1 second, each preview under 2 seconds. Measured figures go in the implementation notes.
- Permission matrix test extended with the three permissions; the read-only review lists `POST /report-runs` as allowed; job lists include `reports.purge` and `reports.recover`.
- Browser check in **Arabic and English at 375 px** and at desktop width, demo company: home as a safety officer and as an administrator; a tile opening its list with the same number; project dashboard; one report of each story, previewed; one PDF and one Excel file in each language; an inspection PDF; a too-large report; My reports.
- `npm run check` passes, apart from lint while `packages/config-eslint` is missing; migrations apply to a fresh local D1 and on top of the Sprint 17 data.
- `03_DATABASE.md`, `04_API.md` and the READMEs of the new and changed modules are updated.

## Implementation notes: dashboards (PLT-46, US-064, US-065), 2026-12-31

The reports half was built after this (see the next notes). On 2026-12-31 the PO accepted the look of the PDF samples (O-330) and chose to build the dashboards first; the test with Cloudflare Browser Run is left until before US-069.

### Differences from the specs

| Item                                         | As built                                                                                                    | Why                                                                                                  |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Draft and waiting risk assessments (PLT-46)  | The list filters **Draft** and **Awaiting approval** now include an open revision of an approved assessment | The counts above the list included them and the list didn't. A number must equal its list.           |
| Permits to sign (`/permits?tab=to_approve`)  | One SQL condition for the list, its count and "Needs you now"                                               | The list looked at the newest 200 waiting permits only, and worked out the signer afterwards.        |
| Archived project (US-065)                    | `/projects/{id}` goes to Details; the Dashboard tab uses `?dashboard`                                       | Existing links must open Details, and the tab must still show its message.                           |
| Home without a connection (US-064 FR-5)      | The home page counts as an offline page                                                                     | The app replaced it with its general offline message, so the links were gone.                        |
| Numbers shown again on going back            | The last answer stays in memory while the app is open, is shown at once and then loaded again               | Otherwise the page is empty on return and loses its place.                                           |
| "Today in my projects" with several projects | Tiles open the overview with every status, or the project list below them                                   | The tiles count all projects that aren't archived; the overview shows Active and On Hold by default. |
| Totals of the overview                       | Not links                                                                                                   | No list covers several projects.                                                                     |
| System Owner's home                          | Unchanged, except for the sentence that promised a dashboard                                                | It was no longer true.                                                                               |

### For whoever adds a source

A statement that joins tables must give columns of the same name their own alias (`.as()`): in a D1 batch such columns become one and shift the others. A test reads every source both ways.

### Changed existing tests

`access.test.ts` and `projects.test.ts` list the new permissions. `search.test.ts` had a check that failed every night between 00:00 and 01:00 Riyadh time (an event "an hour ago" was yesterday); it no longer depends on the hour.

### Known gaps

- **Lint was not run** (`packages/config-eslint` is missing). TypeScript's check for unused names is clean.
- **Browser check as a safety officer** is still to do. The check was made as Company Administrator; the 13 roles are covered by the agreement test.
- **For PO review**: the Arabic texts of the new screens.

### Verification

- API **509 tests**, web **77 tests**, all passing. Type checks and the web production build pass.
- **Agreement test**: for each of the 13 roles every tile of the project dashboard equals the total of the list it opens.
- **Speed**, local runtime, 50 projects and 10,000 records (4,000 actions, 3,000 events, 3,000 permits), median of five: overview **49 ms**, My day **58 ms**, project dashboard **68 ms**. The target was 1 second. No index was added.
- Browser, demo company, Company Administrator. English at 375 px: home, project dashboard, charts, chart as table, a record and back to the same place, overview. Arabic at 375 px: home, home offline, an archived project (simulated answer). English at 1280 px: project dashboard and the workforce tile with its list. Arabic at 1280 px: overview.
- Found and fixed: the names of expiring worker records and equipment certificates were mixed up (see the alias rule above), the offline home page, the project code on the wrong side in Arabic, empty space under the bar chart.

## Implementation notes: report engine and record PDFs (PLT-45, US-069), 2026-12-31

Built: the engine, the PDF of one inspection, permit and safety event, and **My report files**. The list reports and Excel followed (see the next notes).

Samples from the running app, demo data: [English](samples/permit-record-en.pdf) · [Arabic](samples/permit-record-ar.pdf)

### Differences from the specs

| Item                                      | As built                                                             | Why                                                                                           |
| ----------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Name of the page **My reports**           | **My report files** (ملفات تقاريري)                                  | The home page already has "My reports" for reported hazards and incidents                     |
| "Reviewed" safety event (US-068)          | Its severity is decided                                              | The status can still be Reported after the review, for example when an investigation is needed |
| **Make again**                            | Makes the file at once                                               | A record report has no filters to open. List reports will open their page                     |
| Wait of the job queue                     | 1 second instead of 5                                                | A PDF took 5.8 seconds, almost all of it waiting. Now about 1.3 seconds. Emails leave sooner too |
| Photos                                    | Reduced with the Cloudflare Images binding (`IMAGES`)                | An extra Cloudflare service. Without it photos are printed unreduced, within the size limit   |
| Cancelled inspection                      | A PDF only when it had been started, with "Cancelled" on every page  | One that was never started holds nothing                                                      |

### Known gaps

- **PDFs work in development only.** The `BROWSER` binding isn't set up, and the test at Cloudflare is still open (`PDF_SPIKE_RESULTS.md`).
- **Lint was not run** (`packages/config-eslint` is missing).
- **For PO review**: the Arabic texts, and the browser check as a safety officer.

### Verification

- API **532 tests**, web **85 tests**, all passing. Type checks, the web production build and the API dry run pass.
- Real PDFs from the running app, in both languages: two inspections, a permit, a safety event. 1,000 rows with long names and no logo: about 70 to 80 pages, 2 MB, 0.7 seconds of printing.
- Browser at 375 px: the button from request to Download, and My report files, in English and Arabic; the PDF service switched off, in Arabic; My report files at 1280 px in Arabic.
- Found and fixed by looking: in Arabic lines a Latin name pulled the day away from its month; the box on every page touched the text below it; size and time in the wrong order on My report files.

## Implementation notes: list reports (US-066 – US-068, US-113, US-114), 2026-12-31

Built: the 11 reports of O-335 as a page and as PDF, the **Reports** page, and their filters. Excel followed (see the next notes).

Samples from the running app, demo data: [English](samples/safety-event-summary-en.pdf) · [Arabic](samples/safety-event-summary-ar.pdf)

### Differences from the specs

| Item | As built | Why |
| --- | --- | --- |
| Inspection summary and the inspection list | The report counts by the **planned** day, the list filters by the inspected day first | US-066 asks for the planned day. An inspection done in another month than planned stands in different months, so a number and the list behind it can differ |
| Links in the inspection summary | The template's name opens the list, not each number | The list has no filter for "failed" |
| "In force now", "Expired without closure", "Open", "Overdue" | Ignore the period; the page and the file say so | They show how things are now |
| Personal documents (US-114) | Left out together with medical records for readers without `workforce.personal.view`; the report says so | The same rule as the directory |
| Medical dates in a file | The run keeps that it needs `workforce.personal.view` (migration 0034) and checks it again at the build and the download | Someone who loses the right must not open the old file |
| **Make again** of a list report | Opens the report with the same filters and dates | As PLT-45 asks; record PDFs are still made at once |
| Saved filters on report pages | Not offered | Not asked for; the address keeps the filters |

### Known gaps

- **PDFs still work in development only**; the test at Cloudflare is open.
- **Lint was not run** (`packages/config-eslint` is missing).
- **Browser check as a safety officer** is still to do.
- **For PO review**: the Arabic texts of the 11 reports and their pages.

### Verification

- API **570 tests**, web **90 tests**, all passing. Type checks, the web build and the API dry run pass.
- **Agreement**: for each of the 13 roles, seven report totals (inspections, permits, events, actions, risk assessments) equal the lists with the same filters.
- **Sensitive data**: known injury, witness and medical texts appear in no event or workforce report.
- **Speed**, local runtime, 10,000 records, one year: previews of the action, event and permit summaries stay under the target of 2 seconds. The first two took 0.46 and 0.33 seconds while the whole suite ran.
- All 11 reports printed in both languages from the demo data. Looked at closely: six of the files.
- Browser as Company Administrator: Reports page, action performance and own dates at desktop width; action register with its filters in English at 375 px; workforce and event reports with a PDF in Arabic at 375 px.
- Found and fixed: the PDF of a permit in force said "active", the stored word, in place of "In force"; registers left the first page almost empty; the last month's name was cut in Arabic charts; an empty chart had only a title.
- Three slow tests (search, concurrent actions, speed) got a longer time limit. They timed out only when the whole suite ran.

## Implementation notes: Excel (US-070), 2026-12-31

Built: an **Excel** button beside PDF on the 11 reports, and **Export** on 12 lists: actions, inspections, permits, safety events, risk assessments, toolbox talks, waste records, emergency drills, equipment of a project, the company's equipment, the workforce directory and projects.

### How it holds together

- Each list has one place that says which rows it has and in which order. The screen and the file both use it, so they can't differ.
- An export takes the list's own filters (`LIST_EXPORTS`), and reads the ids in the list's order first, then the cells in groups.
- The workbook is written by `platform/reporting/report-xlsx.ts` and `zip.ts`, without a library (T-168).

### Differences from the specs

| Item | As built | Why |
| --- | --- | --- |
| Lists with a register report "use it" | Every list has an export of its own, with the register's columns | A register has a period and fewer filters. The file must hold the rows the list shows, in its order |
| On a phone "in the list's menu" | In the row of Filters and Saved filters, not beside the main button | The lists have no menu |
| Actions above 20,000 rows | The button isn't disabled; the server refuses with the number | This list doesn't count its rows |
| Nationality filter of the workforce export | The file says that it was used, never which one | Nationality is never exported |
| A person from another company in a filter | Not named in the file | A filter is only an id from the address. The inspection report had the same gap; it is closed too |

### Known gaps

- **PDFs still work in development only**; the test at Cloudflare is done with the deployment. Excel files don't need that service.
- **Lint was not run** (`packages/config-eslint` is missing).
- **For PO review**: the Arabic texts, and the acceptance of the sprint.

### Verification

- API **613 tests**, web **92 tests**, all passing. Type checks, the web build and the API dry run pass.
- **Agreement**: for each of the 12 lists, with and without filters, the file has the same rows in the same order as the screen.
- 20,000 rows are exported and 20,001 refused; permission removed while waiting; a read-only company; texts that look like formulas; control characters; midnight in the company's time zone.
- **Opened in Excel**: 30 files (12 lists and 3 reports, in both languages), without a repair message. A file broken on purpose was refused, so the check notices errors.
- Browser as the demo **safety officer**, 375 px: home, project dashboard, action list with an export, a report with Excel, My report files, workforce, projects; in Arabic the permit list and an event report. Arabic at 1280 px: project dashboard and My report files. As Company Administrator: projects at desktop width, and an export with a filter at 375 px.
- Found and fixed: exports without a date filter failed while their list of filters was written.

## Review of the Arabic texts, 2026-12-31

All Arabic texts of the sprint were read beside the English: files, labels and the app. Corrected: "as of" said "until"; the average score was an average of inspections; numbers of rows with a wrong plural; people counted with a singular; two words for "raised"; a.m. and p.m. before the date on ten screens, some from earlier sprints. The notification of an Excel file said PDF, in both languages.

A native speaker who knows the trade hasn't read them yet.

**Five words changed in the whole app**, approved by the PO on 2026-12-31:

| Meaning | Before | Now |
| --- | --- | --- |
| Hazard | خطر, plural المخاطر | مصدر خطر, plural مصادر الخطر |
| Voided | ملغى | مُبطَل; the button "Void" is إبطال |
| High, for a risk | مرتفع | عالٍ (عالية for severity and priority, as before) |
| An inspection that failed its score | راسب | لم يجتز |
| Needs attention | انتباه or متابعة | يحتاج إلى متابعة |

- Unchanged on purpose: خطر where the English says risk, ملغى for cancelled, خطرة for hazardous waste, and تحليل مخاطر العمل, the usual name of a JHA.
- The event type Hazard, the band High and the starter checklist are copied into a company when it is created. A company created before this change keeps the old words there.
