# US-074 — Expiry Reminders, with Document Expiry

| Field    | Value                                                                                  |
| -------- | -------------------------------------------------------------------------------------- |
| Epic     | Epic 11 — Notifications (Doc 14); Doc 31 "Reminder System"                             |
| Priority | Must                                                                                   |
| Status   | Approved                                                                               |
| Sources  | Doc 31; PLT-20, PLT-43; US-075, US-111, US-112; T-50, T-137, T-154, T-186; O-83, O-379 |

## Business Goal

Nobody works with an insurance certificate or a method statement that ran out last month.

## User Story

As a **Safety Officer**, I want to give a document an expiry date and be told in time, so that I can replace it before it runs out.

## Description

### What exists

| Doc 31 asks for              | Today                                      | Since     |
| ---------------------------- | ------------------------------------------ | --------- |
| Certificate, training expiry | 30 days, 7 days and on the day             | Sprint 7  |
| Permit expiry                | Before the end, and expired                | Sprint 13 |
| Equipment certificates, PPE  | Before the date, and expired               | 14, 15    |
| **Document expiry**          | **Nothing: documents have no expiry date** | —         |

### What is added

A document gets an optional **Expires on**. The list shows **Expiring** (30 days or less) and **Expired**, and can be filtered by them. Three reminders, as for certificates.

An expired document can still be opened: people must be able to check the old one (O-379). The page says "Expired on 31 Dec 2026" above the preview.

## Actors

People who may edit the document (US-075); people who are reminded; readers.

## Preconditions

As US-075 for editing.

## User Flow

1. **Upload** "Third-party insurance" → **Expires on** 31 Mar 2027.
2. On 1 March: "1 document expires soon: RMX-02-DOC-0007, Third-party insurance, 31 Mar" → opens it.
3. **New version** → the form asks: "New expiry date" with the old one shown → 31 Mar 2028 → the marks disappear.

## Functional Requirements

The system shall:

1. Store the date on the document (T-186), on upload, when editing details and with a new version. With a new version the choices are: new date, keep the date, or no expiry. One must be chosen if the document had a date.
2. Compute the state with the shared function, in the company's time zone. On the day itself the document is still valid.
3. Filter the lists of both libraries by Expiring and Expired; both work in saved filters.
4. Remind at 30 days, 7 days and on the day: the uploader of the present version, the people who follow the document, and holders of `.manage` of its library.
5. Send **one** notification per person, library and day for several documents (T-137).
6. Name a restricted document only to people who may open it. Others don't get it, and it isn't in their number.
7. Not remind about deleted documents and those in archived projects.
8. Remind again after the date was changed.
9. When a document gets a date less than 30 days away, send only the most urgent reminder that is due.

## Validation Rules

| Field      | Rule                                     | Message                                                      |
| ---------- | ---------------------------------------- | ------------------------------------------------------------ |
| Expires on | A date from 1 Jan 2000 to 50 years ahead | "Check the date."                                            |
| Past date  | Allowed after a warning                  | "This date has passed. The document will be marked Expired." |

## Permission Rules

Setting the date needs the same right as editing the document. Everyone who may see the document sees the date.

## Database Impact

`document.expires_on` (ISO date, nullable) and an index on it. Existing documents have no date.

## API Requirements

- `expiresOn` in `POST` and `PATCH` of a document; in `POST …/versions` `expiry: { mode: 'set' | 'keep' | 'none', on? }`.
- `GET` lists: `expiry=expiring|expired`; every item has `expiresOn` and `expiryState`.

## UI Requirements

- The same badges as for certificates, with words.
- The date in the company's format, left to right in Arabic.

## Error Handling

`422 VALIDATION_FAILED` for the date. A client without the new field keeps working: a new version then keeps the date.

## Notifications

`document.expiring`, `document.expired`, category **Reminders**. They open the document, or the filtered list if there are several.

## Audit Requirements

The date in `document.created`, `document.updated` and `document.version_added`, with old and new value. The timeline shows it, except for restricted documents.

## Acceptance Criteria

- A document that expires in 30 days reminds once today, once in 23 days and once on the day.
- A person who may not open a restricted document learns nothing about it, also not through a number.
- A new version with a new date removes the mark at once.
- The number of the filter **Expiring** equals the marked documents.

## Test Scenarios

- **Positive:** both libraries; several documents in one message; date moved; date reached in the company's time zone.
- **Negative:** deleted, restricted, archived project; uploader without access now; suspended company; job run twice.

## Future Improvements

A default lifetime per category; review by a named person; approval of a new version.
