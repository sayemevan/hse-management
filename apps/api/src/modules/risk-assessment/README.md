# Risk assessment module (Sprint 12: PLT-35, US-059 – US-063)

JSA, JHA and general risk assessments of a project (T-94). One structure for every kind:
steps → hazards → controls, rated on the company risk matrix (the `risk` module, T-87).

| File                           | What it does                                                                                                                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `risk-assessment.schema.ts`    | Revisions, team, steps, hazards, controls, files, hazard types.                                                                                                                                                             |
| `risk-assessment.service.ts`   | The access rule (`riskAssessmentAccess`, T-101), loading, DTOs, register, My tabs, create and copy, header, team, worksheet, rerate, files, revisions, compare, history, comments.                                          |
| `risk-assessment-workflow.ts`  | Review start, transitions, revise, review date, owner transfer, actions from controls.                                                                                                                                      |
| `hazard-type.service.ts`       | The company list of hazard types (seeded on first use).                                                                                                                                                                     |
| `risk-assessment-directory.ts` | `RiskAssessmentDirectory` for other modules (permits, Sprint 13; toolbox talks, Sprint 14) and notification links.                                                                                                          |
| `risk-assessment-usage.ts`     | `registerRiskAssessmentUsage`: hooks called when a revision is superseded or retired. Sprint 13: the permit module registers one (T-110); Sprint 14: the toolbox talk module registers one that keeps the briefed revision. |
| `review-due.job.ts`            | Daily `risk_assessments.review_due` (30 days before and on the review date).                                                                                                                                                |

## Rules worth knowing

- **Revisions are rows** (T-95). Revise copies an approved revision into a Draft with the same
  number; the old one stays in force until the new one is approved, then it is Superseded in the
  same batch. A partial unique index allows one open revision per series. Triggers refuse
  content changes to Approved and Superseded revisions and their child rows, and every delete.
- **The worksheet is saved whole** (T-99) with the revision's `version`. The server diffs by id
  for the history, deletes and re-inserts the Draft's rows, and recomputes every rating from the
  levels on the pinned matrix version. `origin_id` links rows across revisions (compare, and
  actions raised on earlier revisions).
- **Readiness** is the shared `riskAssessmentReadiness` (T-97); submit and approve re-run it.
- **Drafts** (Draft, Submitted, Cancelled) are visible only to the owner, team users and holders
  of `.prepare`, `.approve` or `.manage` (O-205). Their timeline entries stay off the project
  timeline (`project_id` null, snapshot `draft`).
- **Approval** is never by the owner, a team member or the submitter; a company-wide role may
  approve their own only when no other approver exists (recorded `self_approved`). A Critical
  residual refuses approval; a High residual needs a note.
- **Actions** are raised from additional controls of approved revisions through `ActionEngine`
  (source `risk_assessment`, record = control id). The revision itself never changes.
- **Report** (Sprint 18, `risk-assessment-list-report.ts`): approved revisions in force only, with the band
  names kept with each rating.
