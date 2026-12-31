# US-119 — Activity Center

| Field    | Value                                                                         |
| -------- | ----------------------------------------------------------------------------- |
| Epic     | Doc 31 — Epic 16 "Activity Center" (new story, O-353)                         |
| Priority | Should                                                                        |
| Status   | Done (accepted 2026-12-31)                                                    |
| Sources  | Doc 31; Master Rules 03 "Activity Timeline"; PLT-18; T-43, T-190; O-65, O-384 |

## Business Goal

An HSE Director with twelve projects sees in one minute what happened yesterday.

## User Story

As an **HSE Director**, I want the recent activity of all my projects on one page, so that I don't have to open every timeline.

## Description

`/activity` shows the entries that the project timelines already hold (PLT-18), newest first, across the reader's projects. Each entry names its project.

| Doc 31 asks for                                                                                    | Source                         |
| -------------------------------------------------------------------------------------------------- | ------------------------------ |
| New inspection, safety event, permit approval, action completion, document upload, project updates | Exist on the timelines         |
| **User invitation**                                                                                | New company entries, see below |

**Company entries** have no project. Only these actions are shown (T-190): `user.invited`, `user.joined`, `user.suspended`, `user.reactivated`, `user.archived`, `user.restored`. They are written from this sprint on, without the reason. Readers need `users.view`.

## Actors

Everyone with `projects.timeline.view` in at least one project; holders of `users.view`.

## Preconditions

Online.

## User Flow

1. **Activity** → today and yesterday, grouped by day.
2. Filter **Permits** → "Omar Khalid approved RMX-02-PTW-0031 · 09:14" → opens the permit.

## Functional Requirements

The system shall:

1. Use the same rule per project and group as the project's timeline, from **one** function. The rule becomes an SQL condition per set of roles, so one question covers all projects.
2. Apply the hidden rules (restricted documents) as the timeline does.
3. Filter by project, group, person and period; filters stand in the address.
4. Page with the timeline's cursor, 25 at a time.
5. Leave archived projects out, unless one is chosen in the filter.
6. Never show an entry without a project unless its action is on the list above.
7. Put consecutive entries of one person about one record within 10 minutes under one line, which can be opened. All entries stay.

## Validation Rules

Period at most 366 days. A project the reader can't view counts as unknown: no results.

## Permission Rules

No new permission. See O-384.

## Database Impact

Index (`company_id`, `occurred_at`) on `activity_entry`. New timeline actions of the group `users`. No back-fill: the audit log has the older ones.

## API Requirements

- `GET /activity?project=&group=&person=&from=&to=&before=` → `{ items, nextBefore }`; an item is a timeline entry with `project: { id, code, name } | null`.

## UI Requirements

- The timeline's component, with the project's code as a link.
- Day headings "Today", "Yesterday", then the date.
- A link **Activity** on the home screen under **Work**, and on the projects overview.

## Error Handling

As the timeline. Without a right to any entry, the page says "You don't have a project with a timeline" and the link is hidden.

## Notifications

None.

## Audit Requirements

None: reading only. Entries can't be changed (database triggers).

## Acceptance Criteria

- Filtered to one project, the page shows exactly that project's timeline.
- A Safety Officer with two projects sees nothing of a third.
- No draft assessment, permit or talk appears, and no personal history of a worker.
- A person who may see documents in project A but not in B sees document entries of A only.

## Test Scenarios

- **Positive:** 13 roles; different roles on two projects; each filter; two entries in the same millisecond.
- **Negative:** restricted document after its entry was written; archived project; a temporary role that has ended; `UPDATE` and `DELETE` refused.

## Future Improvements

A daily activity email for directors; following one record.
