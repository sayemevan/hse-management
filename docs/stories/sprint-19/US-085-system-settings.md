# US-085 — System Settings

| Field    | Value                                                           |
| -------- | --------------------------------------------------------------- |
| Epic     | Epic 14 — Administration (Doc 14)                               |
| Priority | Should                                                          |
| Status   | Done (accepted 2026-12-31)                                      |
| Sources  | Doc 08 §4; US-013; PLT-06; D-17, D-27, D-28; F-02b, F-09; O-367 |

## Business Goal

Settings are found where people look for them. Prices can be set before launch without a developer.

## User Story

As a **Company Administrator**, I want all settings on one page, so that I don't have to search for them.

As a **System Owner**, I want to set the plan prices, so that companies see the right amount.

## Description

**Company: a Settings page.** About 15 settings pages exist and are linked only from the home screen. `/settings` lists those the reader may open, in groups:

| Group   | Pages                                                                                                                              |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| People  | Users, Roles, Workforce lists                                                                                                      |
| Company | Company profile, Preferences, Subscription                                                                                         |
| Modules | Inspection templates, Safety events, Risk matrix, Risk assessments, Permits, Toolbox talks, PPE, Equipment, Environment, Documents |
| Control | Audit log                                                                                                                          |

Preferences gets two sections: **Notification defaults** (PLT-48) and **Hijri dates in the calendar** (O-382).

**Platform: a Plans page.** Prices per month and per year for the three plans, without VAT. Limits are shown but can't be changed (O-367).

## Actors

Every holder of a settings permission; System Owner (`platform.plans.edit`).

## Preconditions

None.

## User Flow

1. Home → **Settings** → **Modules** → Permits.
2. System Owner → **Platform → Plans** → Pro: 900 a month, 9,000 a year → "Companies see SAR 1,035.00 a month including VAT" → **Save**.

## Functional Requirements

The system shall:

1. List only pages the reader may open. With none, `/settings` shows the "no access" page and the link is hidden.
2. Keep every present address and link.
3. Save the prices of one plan, in riyals with two decimals, or empty for "not set".
4. Use a new price for payments submitted afterwards. Submitted and confirmed payments keep their amounts.
5. Refuse saving when somebody else changed the plan meanwhile.

## Validation Rules

| Field | Rule                                                         | Message                                                |
| ----- | ------------------------------------------------------------ | ------------------------------------------------------ |
| Price | Empty, or 1 – 1,000,000 with up to two decimals              | "Enter an amount between 1 and 1,000,000."             |
| Both  | A warning, not an error, if a year costs more than 12 months | "The yearly price is higher than 12 monthly payments." |

## Permission Rules

Each page keeps its own permission. Plans: `platform.plans.edit`.

## Database Impact

None. `plan` has the columns; audit columns are filled.

## API Requirements

- `GET /platform/plans`.
- `PUT /platform/plans/{code}/prices` `{ monthlyPrice, annualPrice, updatedAt }`.

## UI Requirements

Cards with an icon and one line of explanation; two columns from 768 px. The home screen keeps its settings group and gets the link **All settings**.

## Error Handling

`409 PLAN_CHANGED` when the plan was changed meanwhile.

## Notifications

None. Companies aren't told about a price change; the PO decides how to announce it.

## Audit Requirements

`plan.prices_changed` with old and new prices (platform).

## Acceptance Criteria

- Each of the 13 roles sees exactly the settings pages it can open.
- A new price appears on the subscription page and in the public plan list.
- A payment that was submitted before keeps its amount.

## Test Scenarios

- **Positive:** each role; price set, changed and emptied.
- **Negative:** 0, negative, three decimals; two editors; a company user calling the route.

## Future Improvements

Bank details in the app with a second person's approval (F-09); more plans.
