# US-102 — Spill Report

| Field    | Value                                                                                                                                                            |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 12 — Environmental Management (Doc 27, numbered per O-285)                                                                                                  |
| Priority | Must                                                                                                                                                             |
| Status   | Approved                                                                                                                                                         |
| Sources  | Doc 27 "Spill Report", rule 2 "Significant environmental incidents should require investigation"; US-042; T-90, T-140 – T-142; O-159, O-163, O-289, O-290, O-305 |

## Business Goal

A spill is reported with the facts that decide how serious it is, and a serious one can't be closed without finding the cause.

## User Story

As a **Foreman**, I want to report what was spilled, how much and where it went, so that the right people react at once.

## Description

**Report** → Incident → **Spill**. The incident form of US-042, with a **Spill** section instead of the free "Environment" text:

| Field              | Rule                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Substance          | Required: Diesel / fuel, Oil / lubricant, Hydraulic fluid, Paint / solvent, Chemical, Concrete washout, Sewage, Other |
| Product name       | Optional, 120; required (2–120) for Chemical and Other                                                                |
| Estimated quantity | Required: a number above 0 up to 1,000,000 in **L** or **kg**, or **Not known**                                       |
| Where it went      | Required, one or more: Hard surface, Soil, Drain, Water body, Outside the site                                        |
| Contained          | Required: Yes, Partly, No                                                                                             |
| Clean-up           | Optional, 2,000                                                                                                       |
| Recovered quantity | Optional, same unit, not more than the estimate                                                                       |

### Significant spills (O-290, T-142)

`isSignificantSpill`: **Drain**, **Water body** or **Outside the site** is selected. Then:

- the form says "This spill needs an investigation. Your HSE team will be told now.";
- HSE Directors and HSE Managers are notified when it arrives, whatever the severity;
- an investigation is required, whatever the severity and the type's rule.

If the reviewer corrects "where it went", the rule is worked out again. The old value, the new value and a **reason** are kept in history. Once an investigation has started, a correction doesn't cancel it.

### Missing details (T-141)

The app always asks for the section. A report that arrives without it (from an old copy of the app, or an event reclassified to Spill at review) is accepted and shows **"Spill details missing"**. The reviewer fills it in before finishing the review.

### Who can change it

The reporter until the review starts; the reviewer (`.manage`) during review and investigation, for example when the real quantity is known. Read-only once closed.

## Actors

Reporters, reviewers, HSE leads.

## Preconditions

- PLT-41. Offline: the settings pack is on the device.

## User Flow

1. A generator tank leaks. The foreman, without a signal: **Report** → **Spill** → Diesel, 60 L, Soil and Drain, Partly contained, photos → **Send** → "Not yet sent".
2. Back online: RMX-02-EVT-0021. The Safety Officer and the HSE Manager are notified.
3. Review: Medium is confirmed; **Investigation required** because it reached a drain → a lead is assigned.
4. Causes, recommendations and actions → verification → closed.

## Functional Requirements

The system shall:

1. Require the section in the form for types of kind `spill`, online and offline.
2. Accept, store and mark a report without it.
3. Refuse to finish the review while details are missing.
4. Work out significance with the shared function at report, review and closure.
5. Refuse to close a significant spill without a completed investigation.
6. Record every change of the details with old and new values.

## Validation Rules

As the table. `spill` on a type that isn't a spill: `422 VALIDATION_FAILED`. Offline edits follow the event's conflict review (T-90); the section is compared as one field.

## Permission Rules

As US-042. The details aren't sensitive: everyone who may view the event sees them.

## Database Impact

`safety_event_spill`: `event_id` (unique), `substance`, `product_name`, `quantity`, `unit`, `quantity_unknown`, `reached` (JSON list), `contained`, `clean_up`, `recovered`, audit columns. No `DELETE` (trigger).

## API Requirements

- ⚡ `POST`, `PATCH /api/v1/projects/{projectId}/safety-events…` with `spill`.
- The classify request of US-043 accepts `spill` and `spillChangeReason`.
- Responses gain `spill`, `spillMissing` and `significantSpill`.

## UI Requirements

- "Where it went" as large check buttons with words and icons.
- Numbers use a decimal keyboard and Western digits (O-10); units are in the user's language.
- The event page shows the section right after the description, with "Significant spill" in words.

## Error Handling

| Case                                                              | Response                                           |
| ----------------------------------------------------------------- | -------------------------------------------------- |
| Finishing the review without details                              | `422 SPILL_DETAILS_REQUIRED`                       |
| Closing or acting on a significant spill without an investigation | `409 SAFETY_EVENT_INVESTIGATION_REQUIRED` (exists) |
| Recovered more than estimated                                     | `422 VALIDATION_FAILED`                            |
| Change after closure                                              | existing closed-event error                        |

## Notifications

`safety_event.significant_spill` to `.manage` holders of the project, HSE Directors and HSE Managers. It replaces `safety_event.reported` or `high_reported` for the same person; a Critical report keeps `critical_reported`. If significance only appears at review, HSE Directors and HSE Managers are told then, once.

## Audit Requirements

`safety_event.spill_updated` with old and new values and the reason.

## Acceptance Criteria

- Doc 27 rule 2: a Low spill that reached a drain can't be closed without a completed investigation.
- A spill on hard surface, confirmed Medium, can be closed with actions only.
- A report without the section is accepted offline and blocks the review until it is filled in.
- Nobody gets two notifications for one report.

## Test Scenarios

- **Positive:** each place; quantity not known; reclassification to and from Spill; correction with a reason; offline report and edit.
- **Negative:** no place selected; Other without a name; type rule "optional" with a drain spill; correction without a reason; close without an investigation.

## Future Improvements

Quantity limits per substance set by the company; safety data sheets; spill kit used, taken from the emergency equipment.
