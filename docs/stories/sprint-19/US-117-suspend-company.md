# US-117 — Suspend a Company

| Field    | Value                                                                       |
| -------- | --------------------------------------------------------------------------- |
| Epic     | Epic 14 — Administration (new story, O-353)                                 |
| Priority | Must                                                                        |
| Status   | Done (accepted 2026-12-31)                                                  |
| Sources  | PLT-02, PLT-10 FR-5, PLT-14, PLT-15 FR-2; D-18; T-178, T-179; O-364 – O-366 |

## Business Goal

Misuse or a security incident in one company can be stopped at once, without losing its data and without touching other companies.

## User Story

As a **System Owner**, I want to suspend a company and lift the suspension later, so that I can protect the platform and its customers.

## Description

The platform gets a **Companies** list and a page per company. The status "suspended" exists in the database since Sprint 1; until now nothing sets it.

**Company page:** name, address, contact, status, plan and dates, number of users and projects, storage, payments, extensions and suspensions. It holds **no** work records and no list of the company's people, except the names and emails of its administrators.

| While suspended             |                                                           |
| --------------------------- | --------------------------------------------------------- |
| Signed-in users             | Signed out                                                |
| Sign-in, reset, invitations | Refused, with the message of O-365                        |
| Reminders, emails           | None (T-179)                                              |
| Permits                     | Still expire on time                                      |
| Subscription dates          | Run on (O-366)                                            |
| A payment under review      | Can be confirmed or rejected. The company stays suspended |
| Data and files              | Unchanged                                                 |

## Actors

System Owner: `platform.companies.view`, `platform.companies.suspend`.

## Preconditions

The company is active or read-only.

## User Flow

1. **Platform → Companies** → search "noor" → Al Noor Contracting → **Suspend**.
2. "All 42 users are signed out and can't sign in. For late payment, use read-only mode instead: it starts by itself." Reason: "Stolen administrator account". Tick **Email the reason to the administrators**. Type the company's address `alnoor` → **Suspend**.
3. A user of the company sees: "This workspace is suspended. Contact the platform's support."
4. Later: **Lift suspension** → the company is active or read-only, as its dates say.

## Functional Requirements

The system shall:

1. List companies with search by name and address, and filter by status and subscription state.
2. Suspend in one batch: company status, `company_suspension` row, end of all sessions of the company, audit entry, emails if ticked. Then clear the cache.
3. Refuse sign-in, refresh and every signed-in request of the company from then on, **also while the cache still says active** (T-178).
4. Answer every request on the company's subdomain with `403 COMPANY_SUSPENDED` once the cache is renewed.
5. Lift the suspension: status from the subscription's dates at that moment, "lifted" columns, audit entry, email, cache.
6. Not bring back old sessions: everybody signs in again.
7. Skip suspended companies in every reminder job and in the email job. Reports already waiting in the queue end as failed.
8. Not send again what was missed: after lifting, only reminders that are due then are sent.
9. Keep unsent offline items on the devices. They are sent after the suspension is lifted.

## Validation Rules

| Field        | Rule                                 | Message                      |
| ------------ | ------------------------------------ | ---------------------------- |
| Reason       | 3 – 500 characters                   | "Enter a reason."            |
| Confirmation | The company's address, typed exactly | "Type {address} to confirm." |
| Lift note    | Optional, up to 500 characters       | —                            |

## Permission Rules

Platform permissions, on the base domain only.

## Database Impact

`company_suspension`: `id`, `company_id`, `reason`, `reason_sent`, `suspended_at`, `suspended_by`, `lifted_at`, `lifted_by`, `lift_note`. A unique index allows one open suspension per company. New reason `company_suspended` for ended sessions.

## API Requirements

- `GET /platform/companies?search=&status=&state=&page=`; `GET /platform/companies/{id}`.
- `POST /platform/companies/{id}/suspend` `{ reason, sendReason, confirmSlug }`.
- `POST /platform/companies/{id}/lift-suspension` `{ note? }`.

## UI Requirements

- The suspended page stands on the company's subdomain, in both languages, without the company's logo or data. Offline devices show their stored pages until they connect.
- `Subscriptions` (PLT-14) links each company to its page. Suspended companies are marked there.

## Error Handling

| Case                        | Response                                                              |
| --------------------------- | --------------------------------------------------------------------- |
| Already suspended or lifted | `409 COMPANY_STATUS_CONFLICT` with the present status                 |
| Wrong confirmation          | `422 VALIDATION_FAILED`                                               |
| Clearing the cache fails    | The suspension counts. FR-3 protects until the cache ends (5 minutes) |

## Notifications

Emails `company.suspended` (reason only if ticked) and `company.suspension_lifted` to the active Company Administrators.

## Audit Requirements

`company.suspended` with reason and number of ended sessions; `company.suspension_lifted` with the status that followed. Both stand in the company's log and in the platform's.

## Acceptance Criteria

- A request with a session from before is refused right after the suspension, with a full cache.
- A new sign-in with the correct password in the same minute is refused.
- Another company notices nothing.
- The daily job doesn't lift a suspension; confirming a payment doesn't either.
- After lifting, a company whose trial ended meanwhile is read-only.
- No email or notification is made for a suspended company by any job.

## Test Scenarios

- **Positive:** suspend and lift from active and from read-only; with and without the reason; offline items after lifting.
- **Negative:** two suspensions at once; a company that isn't approved yet; a company administrator calling the route; queue message of a report and of an email made before the suspension.

## Future Improvements

Suspending on a set date; a full export of a company's data after the end of a contract (Q-05).
