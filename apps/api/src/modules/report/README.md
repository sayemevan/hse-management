# Report module (Sprint 18: PLT-45, US-069, US-070)

Requested files: who may ask, the queue, the finished file, and its removal. What a report holds is
defined by the module that owns the records; the layout and the PDF are in `src/platform/reporting`.

| File                 | What it does                                                            |
| -------------------- | ----------------------------------------------------------------------- |
| `report.service.ts`  | Asks for a run, lists one's own runs, gives the file.                   |
| `report-access.ts`   | The access rule, used at the request, at the building and at a download |
| `report.consumer.ts` | Builds one run from the queue: document, PDF or Excel, file, notification. |
| `report.jobs.ts`     | `reports.recover` (frequent) and `reports.purge` (daily).               |

## Rules worth knowing

- **Only the person who asked can open a file**, and only while they still have access to every project in it.
- **A run ends once.** File, state and notification are written in one batch; a trigger refuses a second end.
- **Three attempts**, 30 and 60 seconds apart, when the PDF service doesn't answer. Then the run fails with a reason.
- **Files stay 12 months**, the entry stays longer (O-341).

## PDFs in development

`npm run pdf:dev --workspace @hse/api` beside `npm run dev`. It uses the Chrome installed on the computer.
Outside development the `BROWSER` binding is needed, which isn't set up yet.

## List reports

Defined in `<module>/<module>-list-report(s).ts` and registered in the module's `index.ts`; the filters are
in `packages/shared/src/reports/report-filters.ts`. Preview and file come from the same `build`.
A register has a `count`, so a report that is too large is refused before its rows are read.

## Excel and list exports

Every list report can be a workbook (`reportXlsx`). A list has an export in `<module>/<module>-list-export.ts`,
made with `listExport`: its rows come from the same function as the screen (`actionRows`, `permitRows`, …), so
a new filter or order of a list belongs there. The filters are in `packages/shared/src/reports/report-exports.ts`.
Exports have no preview and don't appear on the Reports page. Name a person from a filter only with
`companyUserName`: the id comes from the request.
