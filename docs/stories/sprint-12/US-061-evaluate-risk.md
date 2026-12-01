# US-061 — Evaluate Risk

| Field    | Value                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Epic     | Epic 09 — Risk Assessment (Doc 14; Doc 23 "Epic 08", O-183)                                                                    |
| Priority | Must                                                                                                                           |
| Status   | Approved                                                                                                                       |
| Sources  | Product Book Doc 23 "Risk Matrix", business rule "Every hazard requires a risk rating"; PLT-34; T-87, T-97, T-99; O-160, O-195 |

## Business Goal

Rate every hazard the same way the whole company rates risk, so that "High" means the same thing in a JSA, a safety event and, later, a permit (Q-22, O-160).

## User Story

As a **Site Engineer**, I want to rate each hazard's likelihood and consequence on the company risk matrix before controls, so that the highest risks get the strongest controls and the approver sees where the danger is.

## Description

Each hazard has an **initial rating** — the risk with no controls beyond what is inherent to the work. The editor opens the **rating picker**: the company matrix grid of the **pinned version** (O-195), likelihood down one side and consequence along the other, labels and descriptions in the user's language, cells showing score and band. Picking a cell (or choosing likelihood and consequence from two lists, for screen readers and narrow screens) stores a **snapshot** computed by the shared `rateRisk` (T-87): matrix version, both levels with labels, score, band key and label.

The worksheet shows each rating as "4 × 4 = 16 · **High**" with the band's word and colour, and the band's required response under the hazard when the band is High or Critical (from the matrix). The assessment header shows the **highest initial band** (stored on the revision for the register, recomputed on every save).

**Matrix changed** (O-195): if the company saves a new matrix version while the revision is Draft, the page shows "The company risk matrix has changed (version 3). **Update ratings**". `POST …/rerate` moves the revision to the current version: same size → every rating is re-scored from its levels on the new version; different size → every initial and residual rating is cleared (history records how many). Editors may also leave the older version; the approver sees "Rated on matrix version 2 (current: 3)".

The server never trusts the score sent by the page: it recomputes every snapshot from the levels and the pinned version on save.

Readiness items (T-97): "Hazard 'Sling failure drops the load' has no initial rating".

## Actors

Editors of the Draft revision.

## Preconditions

- Revision Draft; caller is an editor; the hazard exists (US-060).

## User Flow

1. Hazard "Sling failure drops the load" → **Rate** → grid → Likely × Catastrophic → "4 × 5 = 20 · Critical — Stop work; immediate action …".
2. Hazard "Land and unrig — fall from height" → Possible × Major → 12 · High.
3. Header: Highest initial risk **Critical**.

## Functional Requirements

The system shall:

1. Store initial ratings as snapshots of the pinned matrix version, recomputed on the server with `rateRisk`.
2. Refuse levels outside the pinned matrix's size (`422`).
3. Maintain the revision's highest initial band on every save.
4. Re-rate or clear ratings on `rerate` as O-195, in one batch, and record it.
5. Keep approved ratings unchanged for ever, whatever happens to the matrix.

## Validation Rules

Likelihood and consequence integers 1 … size of the pinned matrix; both or neither.

## Permission Rules

Editors on a Draft revision (as US-060).

## Database Impact

`risk_assessment_hazard`: `initial_likelihood`, `initial_consequence`, `initial_score`, `initial_band`, `initial_snapshot` (JSON labels); `risk_assessment`: `matrix_version`, `highest_initial_band`.

## API Requirements

- Ratings travel in `PUT …/worksheet` as `initial: { likelihood, consequence }`; the response carries the snapshots.
- `POST /api/v1/projects/{projectId}/risk-assessments/{id}/rerate` `{ version }` → the worksheet with the counts of re-scored and cleared ratings.
- `GET /api/v1/risk-matrix/versions/{no}` (PLT-34) for the pinned version.

## UI Requirements

- The grid is the same component as the safety event review; it scrolls inside its card at 375 px; cells are announced as "Likely, Catastrophic, score 20, Critical".
- Band always shown as a word, never colour alone.

## Error Handling

| Case                       | Response                     |
| -------------------------- | ---------------------------- |
| Level out of range         | `422 VALIDATION_FAILED`      |
| Only one of the two levels | `422 RISK_RATING_REQUIRED`   |
| Revision not Draft         | `409 RISK_ASSESSMENT_LOCKED` |
| Stale version              | `409 CONFLICT`               |

## Notifications

None.

## Audit Requirements

Part of `risk_assessment.worksheet_saved` (ratings added or changed); `risk_assessment.rerated` (from and to version, re-scored, cleared).

## Acceptance Criteria

- Doc 23 rule "Every hazard requires a risk rating": a hazard without an initial rating blocks submit and is listed in the readiness panel.
- A score sent by the page that doesn't match the levels is ignored; the stored score is the server's.
- After the company switches from 5×5 to 4×4, Update ratings clears every rating of the Draft; an approved assessment still shows its 5×5 ratings.

## Test Scenarios

- **Positive:** rate on 5×5 and 4×4; change a rating; highest band follows; rerate same size; rerate different size.
- **Negative:** level 5 on a 4×4; one level only; rate on a Submitted revision; tampered score.

## Future Improvements

Rating guidance per hazard type; a heat map of the assessment's hazards; risk register across assessments (Doc 30).
