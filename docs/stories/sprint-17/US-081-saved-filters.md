# US-081 — Saved Filters

| Field    | Value                                             |
| -------- | ------------------------------------------------- |
| Epic     | Epic 13 — Search (Doc 14)                         |
| Priority | Should                                            |
| Status   | Approved                                          |
| Sources  | Master Rules "Saved Filters"; T-162, T-163; O-325 |

## Business Goal

The questions people ask every morning take one tap.

## User Story

As a **Safety Officer**, I want to save my filters under a name, so that I don't set them again every day.

## Description

The **Saved filters** menu is on the search results page and the eleven lists of US-080.

- **Save current filters**: name (2–60), and "Use as my default for this list". The search text is saved too.
- Choosing one applies it. If the user then changes a filter, the menu offers **Update** and **Save as new**.
- Rename, delete, set or remove the default.

**Relative dates** can be saved: Today, Last 7 days, Last 30 days, This month, Overdue where the list has it. Fixed dates stay fixed.

On a project's list the filter works **in every project**. Values that exist only in one project (a place, for example) are saved together with that project, and the filter is shown only there.

The default applies when the list is opened without filters in the address, and before the session's last filters. The chips show it, and **Clear all** shows everything.

## Actors

Every signed-in company user, for their own filters.

## Preconditions

- At least one filter or a search text is active.

## User Flow

1. Actions: Priority High and Critical, Overdue → **Save current filters** "Urgent" → default.
2. Next morning they open Actions on another project: "Urgent" is applied.

## Functional Requirements

The system shall:

1. Keep saved filters per user on the server, so they are on every device.
2. Check them with the list's schema when saved and when used (T-163).
3. Drop values that no longer exist or aren't visible, and say so.
4. Keep at most one default per list.
5. Never give access to anything: the list applies its own rules.

## Validation Rules

Up to 20 per list. Names are unique per list, ignoring case.

## Permission Rules

Own rows only.

## Database Impact

`saved_filter`: `company_id`, `user_id`, `list_key`, `project_id` (nullable), `name`, `name_key`, `params` (JSON, up to 4 KB), `is_default`, audit columns. Unique (`user_id`, `list_key`, `name_key`).

## API Requirements

- `GET /me/saved-filters?list=`; `POST`; `PATCH …/{id}`; `DELETE …/{id}`.

## UI Requirements

- The menu works by keyboard and at 375 px; names keep their own direction.
- Deleting asks first.

## Error Handling

| Case                  | Response                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| 21st filter           | `422 SAVED_FILTER_LIMIT`                                                                           |
| Name used             | `409 SAVED_FILTER_NAME_TAKEN`                                                                      |
| Someone else's filter | `404`                                                                                              |
| Read-only company     | Allowed: it is a personal setting, not a safety record. Listed in `REVIEWED_ALLOWED` for PO review |

## Notifications

None.

## Audit Requirements

None: personal settings.

## Acceptance Criteria

- A filter saved on the phone is on the desktop.
- "Last 7 days" saved today shows other records next week.
- A filter with a removed category still opens, with a notice.

## Test Scenarios

- **Positive:** default; update; same filter on two projects; project-only filter; relative dates across midnight in the company time zone.
- **Negative:** another user's id; invalid parameters; 21st; two defaults at once.

## Future Improvements

Sharing with a team; saved filters on the dashboard (Sprint 18); a notification when a filter finds something new.
