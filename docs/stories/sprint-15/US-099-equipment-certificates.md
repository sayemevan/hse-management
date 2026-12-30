# US-099 — Equipment Certificates

| Field    | Value                                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 10 — Equipment Inspection (Doc 25 feature "Certificate Management"; story added, O-263)                         |
| Priority | Must                                                                                                                 |
| Status   | Approved                                                                                                             |
| Sources  | Doc 25 "Certificate Management", rule 3; Doc 31 "Certificate Expiry"; T-50, T-134, T-137; O-83, O-275, O-278 – O-280 |

## Business Goal

No machine works with an expired third-party certificate because nobody noticed the date.

## User Story

As an **HSE Manager**, I want each machine's certificates with their expiry dates, so that they are renewed in time and I can show them to the client at once.

## Description

### A certificate (O-278)

| Field      | Rule                                                                                                |
| ---------- | --------------------------------------------------------------------------------------------------- |
| Type       | Third-party inspection, Load test, Registration, Insurance, Calibration, Other (name 2–80 required) |
| Number     | Optional, 60                                                                                        |
| Issuer     | Required, 2–120                                                                                     |
| Issued on  | Required, today or earlier                                                                          |
| Expires on | Optional; after the issue date                                                                      |
| File       | One PDF or image, up to 10 MB; can be added later                                                   |

Up to 20 current certificates per item. A certificate that has already expired can be recorded, with a warning.

### States

`expiryState` (T-50): **Valid**, **Expiring** (30 days or fewer), **Expired**, **No expiry**. A type required by the category (O-264) without a current certificate gives **Certificate missing**.

### Renew, correct, void

- **Renew**: a new certificate, pre-filled with type and issuer, that replaces the old one. The old one moves to "Previous certificates" and is no longer reminded.
- **Void** with a reason (5–500), for a mistake. Certificates are otherwise not editable, except to add a missing file.

### Reminders

`equipment.due` (PLT-40) at 30 days, 7 days and on the expiry day. A late or missed run sends the nearest threshold once (`dueReminderThreshold`).

An expired certificate **doesn't** make the item Unavailable (O-275). It is shown on the banner and the card.

## Actors

Equipment managers, readers, the daily job.

## Preconditions

- The item isn't retired.

## User Flow

1. `CR-07` → Certificates → **Add** → Third-party inspection, issuer "Gulf Inspection", expires 9 January → "Expires in 10 days".
2. The digest on 2 January: "1 certificate on RMX-02 expires within 7 days".
3. **Renew** → new dates and file → the old one is under Previous certificates.

## Functional Requirements

The system shall:

1. Add, renew and void certificates and keep all of them.
2. Show state and missing types on the item, the card and the counts.
3. Remind once per threshold for current certificates of items that are on a project and not retired.
4. Serve the file only through the equipment route, after the access check.

## Validation Rules

As the table.

## Permission Rules

Change: `projects.equipment.manage`. Read and open the file: `projects.equipment.view`. Allowed on On Hold projects.

## Database Impact

`equipment_certificate` (type, type_name, number, issuer, issued_on, expires_on, file_id, replaces_id, replaced_at, voided columns). Unique `replaces_id`.

## API Requirements

- `GET`, `POST /api/v1/projects/{projectId}/equipment/{id}/certificates`.
- `POST …/certificates/{certificateId}/renew`, `…/void` `{ reason }`, `…/file`, `GET …/file`.

## UI Requirements

- State in words with an icon ("Expires in 10 days"); expired first.
- Previous certificates folded.

## Error Handling

| Case                                   | Response                           |
| -------------------------------------- | ---------------------------------- |
| Renew or void a replaced or voided one | `409 EQUIPMENT_CERTIFICATE_CLOSED` |
| 21st current certificate               | `409 EQUIPMENT_LIMIT`              |
| Expiry not after issue                 | `422 VALIDATION_FAILED`            |
| Second file                            | `409 EQUIPMENT_LIMIT`              |

## Notifications

`equipment.certificate_expiring`, `equipment.certificate_expired` (digests).

## Audit Requirements

`equipment.certificate_added`, `.certificate_renewed`, `.certificate_voided`, `.certificate_file_added`.

## Acceptance Criteria

- Doc 25 rule 3: an expired certificate is shown at once and reminded on the expiry day, once.
- A renewed certificate stops the old one's reminders the same day.
- Two people renewing the same certificate at once: one succeeds, the other is told it changed.

## Test Scenarios

- **Positive:** each state at its boundary; renew chain; missing required type; no expiry; file added later; an item on two projects reminds both.
- **Negative:** renew twice; void a replaced one; retired item; file opened by someone without view; delete in SQL.

## Future Improvements

Certificate types as a company list; blocking use on expiry as a category setting (O-275); linking third-party reports to inspections.
