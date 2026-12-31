# Permit module (Sprint 13: PLT-36, US-047 – US-052)

The Permit to Work engine (T-103): company permit templates with immutable published versions
(T-104) and project permits pinned to one version, run through the D-12 workflow.

| File                  | What it does                                                                                                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `permit.schema.ts`    | Templates, template versions, permits, crew, risk assessment links, approvals, checks, extensions, suspensions, files.                                                                                                    |
| `template.service.ts` | Seeds (six templates on first use), list, create, duplicate, draft open / save / discard, publish, retire, reactivate, delete (never published, never used), options.                                                     |
| `permit.service.ts`   | The access rule (`permitAccess`, `mayViewPermit`, T-111), signer eligibility (O-213), loading, DTOs, register, board, My permits, nearby, create and copy, header, crew, links, request checks, files, history, comments. |
| `permit-workflow.ts`  | Review start and every transition of `PERMIT_WORKFLOW` (T-105), actions from permits (T-113).                                                                                                                             |
| `expiry.job.ts`       | `permits.expiry` on the 15-minute cron (`frequentJobs`, T-107).                                                                                                                                                           |
| `permit-usage.ts`     | The risk assessment usage hooks (T-110): superseded or retired revisions flag open permits and notify.                                                                                                                    |
| `permit-directory.ts` | `PermitDirectory` for notification links.                                                                                                                                                                                 |

## Rules worth knowing

- **Template versions never change once published** (trigger). A template has at most one draft;
  publishing supersedes the previous version. A permit pins `template_version_id` and reads its
  fields, checks, slots, steps and validity from it for ever.
- **Expiry is never late** (T-107): `effectivePermitStatus` turns Approved and Active permits past
  `ends_at` into Expired on every read and write; the 15-minute job stores it and notifies once
  (reminder keys per permit and end time, so an extension re-arms them).
- **Approvals are rows** (`permit_approval`, T-106): one per decision, per step and round. Request
  changes voids the round; resubmitting starts the next round at step 1. A partial unique index
  allows one approval per step and round.
- **Separation of duties, no fallback** (O-213): a signer needs `.approve` and one of the step's
  roles on the project; the requester, the person in charge and the signer of another step of
  the round can't sign.
- **Visibility** (as built): Drafts are seen by the requester, the person in charge, `.control` and
  `.manage`; submitted permits not yet approved also by `.approve` holders; Approved, Active,
  Expired and Closed permits by every reader. Not-yet-approved entries stay off the project
  timeline.
- **Closed is final**: triggers refuse every update of a Closed permit and every change to its
  child rows; closure checks are inserted before the status update in the close batch. Permits
  and their files are never deleted.
- **Risk assessments** are read only through `RiskAssessmentDirectory`; activation, resume and
  extension re-check `isUsable` for every link.
- **PDF** (Sprint 18, `permit-report.ts`): from the approval on, with "Copy made on …" on every page. It is
  separate from Print and never replaces the permit in the app. Permits have no History entry for it.
- **Reports** (Sprint 18, `permit-list-reports.ts`): the summary counts a permit once, by its last submission.
  Step times use every round; a turn starts at the submission or at the approval of the step before.
