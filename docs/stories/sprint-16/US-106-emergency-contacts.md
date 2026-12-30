# US-106 — Emergency Contact List

| Field    | Value                                                                                          |
| -------- | ---------------------------------------------------------------------------------------------- |
| Epic     | Epic 13 — Emergency Management (Doc 28, story added per O-285)                                 |
| Priority | Must                                                                                           |
| Status   | Approved                                                                                       |
| Sources  | Doc 28 "Emergency Contact List", rule 1; US-029 (not the same list); T-41, T-149; O-296, O-302 |

## Business Goal

Anyone on site can call the right person or service in two taps, also without a data connection.

## User Story

As a **Worker**, I want to see who to call in an emergency on my project, so that I don't lose time searching.

## Description

One list per project, up to **30** contacts, in two groups with their own order:

| Field     | Site emergency team                                                                                   | External services                                                                           |
| --------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Role      | Incident controller, Fire warden, First aider, Rescue team, Security, Spill team, Other (named)       | Civil defence, Ambulance, Police, Hospital, Utility, Environmental authority, Other (named) |
| Name      | A project user, a workforce member or a typed name (2–120)                                            | Name (2–120)                                                                                |
| Phone     | Required; filled in from the user's or worker's profile when the person adding it may see that number | Required. Short numbers of 3–6 digits are allowed                                           |
| 2nd phone | Optional                                                                                              | Optional                                                                                    |
| Hours     | Optional, 60 ("Day shift")                                                                            | Optional, 60 ("24 hours")                                                                   |
| Note      | Optional, 200                                                                                         | Optional, 200 (address, gate, account number)                                               |

- The name and phone are **stored on the contact**. A linked person who has left the project shows "No longer on this project" to `.manage` holders, but stays listed until someone replaces them.
- **Nothing is seeded** (O-296). Until an external service exists, the tab shows "Add your emergency numbers" to managers and "Ask your supervisor for the emergency numbers" to others.
- **Copy from another project**: `.manage` holders can copy the external services of a project they may view, then check each number before saving.
- Adding a person tells the adder: "Everyone on this project will see this phone number." Workers' family contacts (US-029) are never offered.

## Actors

Everyone on the project (read and call), `.manage` holders.

## Preconditions

- For offline reading: the project was opened online on this device.

## User Flow

1. The Safety Officer: **Emergency → Edit contacts** → adds Civil defence, the nearest hospital and the first aider of the day shift → sorts them.
2. A worker in the basement without a signal opens **Emergency** → taps **Call** next to the first aider.

## Functional Requirements

The system shall:

1. Store, order, change and remove contacts per project.
2. Show them to every `.view` holder, online and from the pack.
3. Allow short service numbers as well as full numbers.
4. Refuse a 31st contact.
5. Keep removed contacts in history.
6. Warn managers when a linked person has no access or assignment on the project any more.

## Validation Rules

As the table. Full numbers use the existing phone check; short numbers have 3–6 digits, external services only.

## Permission Rules

`projects.emergency.view` reads, `.manage` writes. The phone suggestion uses the adder's own rights to the profile.

## Database Impact

`emergency_contact`: `group`, `role`, `role_name`, `user_id`, `workforce_member_id`, `name`, `phone`, `phone_alt`, `hours`, `note`, `position`, `removed_at/by`, `version`, audit columns.

## API Requirements

- `GET`, `POST /api/v1/projects/{projectId}/emergency/contacts`; `PATCH`, `DELETE …/{id}` (removes with a flag); `PUT …/contacts/order`; `POST …/contacts/copy` `{ fromProjectId, contactIds }`.

## UI Requirements

- Each contact: role, name, number, and a **Call** button (`tel:`) at least 56 px high. On a desktop the number can be copied.
- Numbers in `<bdi dir="ltr">`. External services first.
- Sorting also works with buttons (Move up, Move down), not only by dragging.

## Error Handling

| Case          | Response                      |
| ------------- | ----------------------------- |
| 31st contact  | `409 EMERGENCY_CONTACT_LIMIT` |
| Invalid phone | `422 VALIDATION_FAILED`       |
| Stale version | `409 CONFLICT`                |

## Notifications

None.

## Audit Requirements

`emergency_contact.added`, `.updated`, `.removed`, `.reordered`, `.copied`. The history entry shows role and name, not the phone number.

## Acceptance Criteria

- Doc 28 rule 1: the list belongs to one project.
- A Worker sees and can call every contact, also with the server stopped.
- A change reaches a phone's saved copy at its next connection.
- The app suggests no emergency number by itself.

## Test Scenarios

- **Positive:** each kind of person; short number; order; copy; removed person's warning; pack content.
- **Negative:** 31 contacts; Worker edits; copy from a project the user can't view; short number for a team member; read-only company can still read.

## Future Improvements

Duty rota per shift; printed poster with a QR code.
