# US-116 — Extend a Trial

| Field    | Value                                                                           |
| -------- | ------------------------------------------------------------------------------- |
| Epic     | Epic 14 — Administration (new story, O-353)                                     |
| Priority | Must                                                                            |
| Status   | Done (accepted 2026-12-31)                                                      |
| Sources  | D-29, D-30; PLT-10, PLT-14, PLT-15; O-38; T-22, T-23, T-26, T-180; O-362, O-363 |

## Business Goal

A company that needs two more weeks to decide doesn't get lost, and doesn't have to pretend a payment.

## User Story

As a **System Owner**, I want to give a company more trial days, so that they can finish testing.

## Description

The company page of the platform (US-117) gets **Extend trial**. The System Owner chooses the days, sees the new end date, and gives a reason. The company can write again at once if it was read-only.

## Actors

System Owner (`platform.trials.extend`).

## Preconditions

- The company never had a confirmed payment (O-363).
- The company isn't suspended.

## User Flow

1. **Platform → Companies** → Al Noor Contracting: "Read-only since 28 Dec, trial ended."
2. **Extend trial** → 14 days → "New end: 14 Jan 2027, end of day in Riyadh" → reason "Waiting for their management" → **Extend**.
3. The company's banner changes from read-only to "Trial, 14 days left".

## Functional Requirements

The system shall:

1. Add 1 to 30 days per extension, at most 60 in total (O-362). The days count from today or from the present end, whichever is later.
2. End the trial at the **end of that day** in the company's time zone.
3. In one batch: `trial_ends_at`, the extension row, the state and company status through the existing transition, audit entry, email.
4. Clear the cache afterwards, so that the company can write at once.
5. Restart the 7 / 3 / 1 day reminders for the new end. Their keys contain the date, so this needs no change.
6. Refuse a second extension that was started from an old page: the present end is sent with the request.
7. Keep a payment that is waiting for review untouched. The dialog mentions it, with a link.

## Validation Rules

| Field  | Rule                                      | Message                             |
| ------ | ----------------------------------------- | ----------------------------------- |
| Days   | 1 – 30, and total ≤ 60                    | "Up to {n} more days are possible." |
| Reason | 3 – 300 characters, for the platform only | "Enter a reason."                   |

## Permission Rules

`platform.trials.extend`. Companies see the new date, not the reason.

## Database Impact

`subscription_extension`: `id`, `company_id`, `subscription_id`, `previous_end`, `new_end`, `days`, `reason`, `created_at`, `created_by`. Never changed or deleted.

## API Requirements

- `POST /platform/companies/{id}/trial-extension` `{ days, reason, expectedTrialEnd }` → the company's subscription.

## UI Requirements

The new end date is shown before confirming, with the weekday. Earlier extensions are listed on the company page.

## Error Handling

| Case                                  | Response                                       |
| ------------------------------------- | ---------------------------------------------- |
| A confirmed payment exists; suspended | `409 TRIAL_NOT_EXTENDABLE` with the reason     |
| Total above 60 days                   | `422 TRIAL_EXTENSION_LIMIT` with the days left |
| End date changed meanwhile            | `409 COMPANY_STATUS_CONFLICT`                  |

## Notifications

Email `subscription.trial_extended` and an in-app notice to the Company Administrators: the new end date and what happens after it.

## Audit Requirements

`subscription.trial_extended` with old and new end, days and reason. `subscription.read_only_ended` when it applies.

## Acceptance Criteria

- A read-only company can create a record right after the extension.
- The daily job doesn't undo the extension.
- The reminder for "7 days left" comes again before the new end.
- A company that has paid once can't get an extension, also when its period has ended.

## Test Scenarios

- **Positive:** running trial; ended trial; with a payment under review; two extensions; a time zone with daylight saving.
- **Negative:** 0, 31 and 61 days; paid company; suspended company; double click; a company user calling the route.

## Future Improvements

Extra time for paying companies, with invoicing (F-10).
