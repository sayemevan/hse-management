# US-072 — Email Notifications

| Field    | Value                                                                         |
| -------- | ----------------------------------------------------------------------------- |
| Epic     | Epic 11 — Notifications (Doc 14); Doc 31 — Epic 16                            |
| Priority | Must                                                                          |
| Status   | Done (2026-12-31), waiting for acceptance                                     |
| Sources  | D-10, D-21, D-33; ADR-002; Doc 31; PLT-05, PLT-48; O-61, O-114; O-374 – O-376 |

## Business Goal

A critical event at night, or an action that is due tomorrow, reaches people who haven't opened the app.

## User Story

As a **Project Manager**, I want one email in the morning with what waits for me, so that I start with the right thing.

## Description

Two new emails. Everything about when and to whom stands in PLT-48.

**1. Urgent** — one or more urgent notifications.

> **Urgent: critical event reported on RMX-02**
> Sara Ahmed reported a critical event: RMX-02-EVT-0014, "Scaffold board fell from level 3".
> [Open the event]

**2. Daily summary** — unread notifications since the last summary, by category.

> **Your summary for Sunday, 3 January: 4 tasks, 6 reminders**
> **My tasks**: Permit RMX-02-PTW-0031 waits for your approval · …
> **Reminders**: Action RMX-02-ACT-0112 is 3 days overdue · …
> [Open notifications]

At most 10 lines per category, then "and 7 more". Under each email: why the person gets it, and a link to **Notification settings**.

## Actors

Active company users.

## Preconditions

The person's settings ask for the email, and the notification is still unread.

## User Flow

1. A critical event is reported at 22:10. At the latest at 22:25 the HSE Manager has the email.
2. They tap the button, sign in if necessary, and are at the event.

## Functional Requirements

The system shall:

1. Use the sentences of the app (T-185), the reader's language (D-21) and the company's date format and time zone.
2. Link to the address that opens the notification: it marks it as read, checks access and goes to the record.
3. Keep that address after signing in, and only accept addresses of the same workspace.
4. Send no summary without a line.
5. Send HTML and plain text with the existing layout; Arabic from right to left, codes left to right.
6. Leave out personal content: titles and numbers only (O-376). Titles are cut at 80 characters.
7. Name the company in the sender line's text and in the footer.

## Validation Rules

None.

## Permission Rules

Checked for each line when the email is made, and again when it is opened.

## Database Impact

None besides PLT-48. Two templates: `notification.urgent`, `notification.summary`.

## API Requirements

None. The link uses `GET /notifications/{id}/open`.

## UI Requirements

Readable at 320 px, without images. Subject under 70 characters where the titles allow it.

## Error Handling

As PLT-05 and PLT-48. If the provider's daily limit is reached, emails wait and are tried again up to 5 times; then they fail and are logged.

**Before the first real customer:** look at the expected number of emails (O-374) and choose the Resend plan.

## Notifications

This story sends them.

## Audit Requirements

None per email; `email_outbox` keeps recipient, template, state and time.

## Acceptance Criteria

- A critical event emails its recipients within 15 minutes, once.
- The summary contains exactly the unread notifications of the chosen categories since the last one.
- A person with everything read gets no summary.
- An Arabic reader gets Arabic, whatever language the sender uses.
- The links of an email lead to the right record after signing in, and to "no access" when access was lost.

## Test Scenarios

- **Positive:** one and several urgent ones; 25 lines; both languages; texts with `<`, `&` and Arabic with codes.
- **Negative:** foreign address in the link; provider error; limit of 10 per day; person suspended between the notification and the job.

## Future Improvements

Replying to a comment by email; a weekly summary for managers; scheduled reports (O-331).
