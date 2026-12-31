# US-071 — Notification Center

| Field    | Value                                                        |
| -------- | ------------------------------------------------------------ |
| Epic     | Epic 11 — Notifications (Doc 14); Doc 31 — Epic 16           |
| Priority | Must                                                         |
| Status   | Done (accepted 2026-12-31)                                   |
| Sources  | Doc 31 "Notification Center"; PLT-17; T-40, T-41, T-42; O-63 |

## Business Goal

With 102 kinds of messages, the one that matters must be easy to find.

## User Story

As a **Safety Officer**, I want to filter my notifications, so that I find the message about one project from last week.

## Description

The center exists since Sprint 6: bell with counter, newest ten, mark as read, mark all as read, a page with **All** and **Unread**, one year of history. This story adds:

- filters by **category**, **project** and **period**;
- **mark as unread**, to come back to it later;
- a mark for **urgent** ones, shown first in the bell while unread;
- a link to the settings (PLT-48).

## Actors

Every company user.

## Preconditions

Signed in on the company's subdomain.

## User Flow

1. Bell → **See all** → filter **My tasks**, project RMX-02 → opens "Permit RMX-02-PTW-0031 waits for your approval".
2. No time now → **Mark as unread**.

## Functional Requirements

The system shall:

1. Filter by one or more categories, one project, and a period; filters stand in the address.
2. Offer only projects that occur in the person's own notifications. A project they lost keeps its name there; opening is still checked (T-41).
3. Mark one own notification as unread. That never causes another email.
4. In the bell, show up to three unread urgent ones from the last 24 hours first, with the word "Urgent".
5. Mark all as read **within the present filter**, and say how many.
6. Show those of a switched-off category only with **Also hidden ones** (PLT-48 FR-3).

## Validation Rules

Period at most one year. Unknown category: `422`.

## Permission Rules

Own notifications only. Works in a read-only company.

## Database Impact

None besides PLT-48.

## API Requirements

- `GET /notifications?unread=&category=&project=&from=&to=&hidden=&before=`.
- `POST /notifications/{id}/unread` → `204`.
- `POST /notifications/read-all` `{ category?, project?, from?, to? }` → `{ marked }`.

## UI Requirements

- Filters as on the other lists (US-080), in a panel on a phone.
- Empty with filters: "Nothing matches these filters" with **Clear filters**.
- Category as a word, with an icon.

## Error Handling

As PLT-17.

## Notifications

None.

## Audit Requirements

None.

## Acceptance Criteria

- Read notifications stay in the history for a year.
- **Mark all as read** with a filter leaves the others unread.
- The counter equals the unread ones that aren't hidden.

## Test Scenarios

- **Positive:** each filter and combinations, paging, unread again, urgent first, both languages.
- **Negative:** another user's id; a project of another company; a lost project; read-only company.

## Future Improvements

Grouping several messages about one record.
