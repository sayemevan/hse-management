# US-051 — Activate Permit

| Field    | Value                                                                                                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 07 — Permit Engine (Doc 14; Doc 21 "Epic 06", O-206)                                                                                                                                                                 |
| Priority | Must                                                                                                                                                                                                                      |
| Status   | Approved                                                                                                                                                                                                                  |
| Sources  | Product Book Doc 12 §2 "Work Execution", "Monitoring", §8, §9, §12, §16; Doc 21 "Activate Permit", "Suspend Permit", "Resume Permit", "Expiry Monitoring"; T-105, T-107, T-108, T-110, T-112; O-215 – O-218, O-224, O-231 |

## Business Goal

Approval on paper isn't enough: the work front must be checked when the work actually starts — gas tested, isolated, barricaded, crew briefed — and the permit must stop being "in force" the moment conditions change (Doc 12 §8, §9; Doc 21 "Work cannot begin until the permit is approved").

## User Story

As a **Supervisor** issuing permits on site, I want to activate an approved hot work permit only after I record the gas test and confirm each precaution and approval condition, suspend it if the gas alarm sounds, resume it after a new test, and extend it when the job runs late, so that work runs only while it is safe and authorised.

## Description

### Activate

**Who**: a holder of `projects.permits.control` (O-216). **When**: Approved, from 15 minutes before `starts_at` to `ends_at` (`409 PERMIT_ACTIVATION_WINDOW`), project accepts records (O-224).

The **Activate** sheet:

- the template's **Activation checks**: confirmations (Yes / No / N/A), **readings** with their unit and limits shown ("LEL — limit ≤ 10 %"), notes;
- each **approval condition** to confirm ("Fire watch until 16:30" ☐);
- "**Crew briefed** on the permit and its risk assessment" to confirm, with the crew list;
- the **linked risk assessments** with their status ("In force", or "Superseded — link the current revision", T-110);
- **nearby permits** (O-231).

Activation readiness (T-108, stage `activation`): every required item answered, "must be Yes" answered Yes, readings within limits (a reading outside its limits is recorded in the sheet as **failed** and blocks activation — the sheet says "Do not start work"), conditions confirmed, crew briefed, every link `isUsable` (`409 PERMIT_RISK_ASSESSMENT_NOT_USABLE`). On success: **Active**, `activated_at/by`, checks stored as occasion `activation`, notifications. The page shows "**In force** · issued by … at 07:52 · ends 16:00 (8 h 8 min left)".

### Suspend and resume (O-217)

**Suspend** (Active, not suspended): person in charge, `.control` or `.approve` holder; reason 5–500 → Suspended flag, `permit_suspension` row; the permit is **not in force**; the board and page show "Suspended — work stopped: Gas alarm in Zone B"; the end time keeps running.

**Resume** (`.control`, project accepts records): re-answer every Activation item marked "Re-check on extension and resume" (occasion `resume n`), re-check links; optional note → in force again.

### Extend (O-218)

**Extend** (`.control`, Active, not suspended, before `ends_at`): new end time ≤ current end + template maximum duration; extension count < template maximum (`409 PERMIT_EXTENSION_LIMIT`); reason 5–500; re-check items (occasion `extension n`) and links. `ends_at` changes; `original_ends_at` stays; the expiry notices are re-armed (O-220). After expiry: no extension (copy into a new request).

### Crew and files while active

The person in charge or `.control` may change the crew (O-212) and add files (O-225) on Approved and Active permits; each change is in History and on the printed permit.

## Actors

Issuers (`.control`), persons in charge, signers (`.approve`, suspend only), crew (notified).

## Preconditions

- Activate: Approved, inside the window, project accepts records.
- Resume / extend: Active (suspended / not suspended), not effectively Expired.

## User Flow

1. 07:45 — Supervisor opens RMX-02-PTW-0014 → **Activate**.
2. Records LEL 0 %, confirms combustibles removed, extinguisher, fire watch present; confirms "Fire watch until 16:30" and "Crew briefed".
3. **Activate** → In force; crew users notified.
4. 11:10 — Safety Officer **Suspends**: "Gas alarm in Zone B".
5. 11:40 — Supervisor **Resumes** with a new LEL reading 0 %.
6. 15:30 — Supervisor **Extends** to 18:00: "Last bracket delayed by crane availability"; LEL 0 %.

## Functional Requirements

The system shall:

1. Activate only inside the window, with activation readiness complete, conditions and briefing confirmed, links usable, the project accepting records.
2. Store every check occasion (activation, each resume, each extension) with readings, user and time.
3. Treat a reading outside its limits as failing readiness and record it.
4. Suspend and resume through the workflow; a suspended permit is not in force anywhere (register, board, `/me`, print).
5. Extend within the template's limits, keep the original end, re-arm expiry notices.
6. Refuse every one of these after the effective end time (`409 PERMIT_EXPIRED`).

## Validation Rules

Readings numeric with the item's decimals; reasons 5–500; extension: new end > current end, ≤ current end + maximum duration; extensions ≤ template maximum.

## Permission Rules

Activate, resume, extend: `.control`. Suspend: person in charge, `.control`, or `.approve` on the project. Crew and files while active: person in charge, `.control`.

## Database Impact

`permit`: `activated_at/by`, `suspended` flag, `extension_count`, `ends_at`, `original_ends_at`; `permit_check` (occasion, item key, answer, reading, passed, note, by, at); `permit_approval.condition_confirmations` (or a confirmation row per condition); `permit_suspension`; `permit_extension`.

## API Requirements

- `POST /api/v1/projects/{projectId}/permits/{id}/transitions`:
  - `{ to: 'activate', version, checks: [{ key, answer?, reading?, note? }], conditionsConfirmed: [conditionId], crewBriefed: true }`
  - `{ to: 'suspend', reason }` · `{ to: 'resume', version, checks, note? }`
  - `{ to: 'extend', version, endsAt, reason, checks }`
- `PUT …/permits/{id}/crew` (Approved, Active per permissions); `POST …/files`.

## UI Requirements

- Check rows have large Yes / No / N/A buttons (≥ 44 px); readings open the numeric keypad (`inputmode="decimal"`); out-of-limit readings show "Outside limit (≤ 10 %) — do not start work" in text with an icon.
- The Activate button stays disabled with the readiness list shown until everything passes.
- In force / Suspended banners use words and icons; the countdown is text ("2 h 10 min left").
- Sheets are full-screen on a phone.

## Error Handling

| Case                                                             | Response                                                     |
| ---------------------------------------------------------------- | ------------------------------------------------------------ |
| Outside the activation window                                    | `409 PERMIT_ACTIVATION_WINDOW`                               |
| Checks incomplete or failing, conditions or briefing unconfirmed | `422 PERMIT_INCOMPLETE` (parts)                              |
| Link not usable                                                  | `409 PERMIT_RISK_ASSESSMENT_NOT_USABLE` (references)         |
| Extend / resume when suspended / not suspended                   | `409 PERMIT_TRANSITION_NOT_ALLOWED`                          |
| Extend while suspended                                           | `409 PERMIT_SUSPENDED`                                       |
| Extension limit or too long                                      | `409 PERMIT_EXTENSION_LIMIT`, `422 PERMIT_DURATION_TOO_LONG` |
| After the end time                                               | `409 PERMIT_EXPIRED`                                         |
| Project On Hold (activate, resume, extend)                       | `409 PROJECT_NOT_ACCEPTING_RECORDS`                          |

## Notifications

`permit.activated`, `permit.suspended`, `permit.resumed`, `permit.extended` (requester, person in charge, crew users).

## Audit Requirements

`permit.activated` (readings), `permit.suspended` (reason), `permit.resumed` (readings), `permit.extended` (from, to, reason, readings), `permit.crew_changed`, `permit.file_added`.

## Acceptance Criteria

- Doc 12 §9: a permit linked to a risk assessment that was retired after approval can't be activated.
- Doc 12 §16 / Doc 21: an approved permit can't be activated before its window, nor after its end.
- A gas reading above its limit blocks activation and is kept in History.
- A suspended permit doesn't count as in force anywhere and can only resume after the re-check items are answered again.
- The original end time is still shown after an extension.

## Test Scenarios

- **Positive:** activate in the window; suspend / resume with re-checks; extend within limits; crew change while active; files while active.
- **Negative:** before window; after end; failing "must be Yes"; reading out of limits; unconfirmed condition; briefing not confirmed; unusable link (superseded, retired, review overdue); extension over limit / too long / while suspended; resume without re-check; On Hold project; non-`.control` activator; read-only company.

## Future Improvements

Gas detector integration; scheduled re-test reminders during the shift (e.g. every 2 hours); QR code on the posted permit; activation offline with later sync; the performer's acceptance as a separate signature.
