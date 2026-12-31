# US-064 — Dashboard Overview: My Day, and My Projects

| Field    | Value                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------ |
| Epic     | Epic 10 — Reports & Dashboard (Doc 14)                                                                             |
| Priority | Must                                                                                                               |
| Status   | Approved                                                                                                           |
| Sources  | Doc 05 §5; Doc 13 §14; Doc 30 "Personal Dashboard", "Company Dashboard"; T-171, T-172; O-332 – O-334, O-350, O-351 |

## Business Goal

Everyone starts the day knowing what waits for them. Managers see which project needs help.

## User Story

As a **Supervisor**, I want the first screen to tell me what I must do today, so that nothing waits because I didn't know.

As an **HSE Director**, I want all projects side by side, so that I know where to go first.

## Description

### Home: My day

Three parts, on every company user's home screen.

**1. Needs you now** — up to 10 items, most urgent first, each opening its record:

| Item                                                                         | From             |
| ---------------------------------------------------------------------------- | ---------------- |
| Permits waiting for **my** signature                                         | Permits          |
| My actions overdue or due today; completed ones I verify                     | Actions          |
| Inspections assigned to me, overdue or planned today; ones I may approve     | Inspections      |
| Investigations I lead that are overdue or due in 3 days; events I may review | Safety events    |
| Risk assessments waiting for my approval                                     | Risk assessments |
| Toolbox talks I conduct today                                                | Toolbox talks    |

Order: overdue (longest first), then permits waiting, then due today, then the rest. "Show all" per type opens the matching personal list (`/my-actions`, `/permits`, …).

**2. Today in my projects** — tiles for people with projects: permits in force, inspections planned today, open Critical and High events, overdue actions. With one project they open its lists. With several they open the projects overview, or for people without it a short list of projects with their numbers.

**3. Links** — today's home links, grouped: **Work**, **Company**, **Settings**, **Account**. Groups with more than 6 links are collapsed on a phone. **Report an event** stays a large button at the top. No link disappears.

With nothing waiting: "Nothing needs your attention today."

System Owners keep their present home.

### Projects overview

For holders of `dashboard.company.view`, at `/overview`, linked at the top of the home screen. It covers the projects this person may view, without archived ones.

- **Totals** over these projects: the tiles below, added up.
- **One row per project**: code, name, status, open Critical and High events, overdue actions, overdue inspections, permits in force, overdue investigations, risk assessments past review, workers who need attention. Each number opens that project's list. On a phone each project is a card.
- **Order**: by overdue plus Critical and High events, highest first; or by name.
- **Charts (2)**: safety events per month by family over the last 12 months; overdue actions by project (the 10 highest).
- Filter by project status; default Active and On Hold.

A module the reader can't see in a project shows "—", not 0.

## Actors

Every signed-in company user; holders of `dashboard.company.view`.

## Preconditions

- Signed in on a company subdomain.

## User Flow

1. A supervisor opens the app: "Hot work permit RMX-02-PTW-0031 waits for your signature" → opens it.
2. An HSE Director opens **Projects overview**: RMX-07 is on top with 14 overdue actions → taps 14 → the list.

## Functional Requirements

The system shall:

1. Show only items the person can act on now. A permit appears only to those the current step allows.
2. Remove an item as soon as it is done, on the next load.
3. Give every number the address of its list (PLT-46).
4. Say which projects are included when the reader doesn't see all of them ("8 projects you can view").
5. Keep the links usable when the numbers fail or the device is offline.

## Validation Rules

None.

## Permission Rules

| Part                       | Needs                                                   |
| -------------------------- | ------------------------------------------------------- |
| My day                     | Signed in                                               |
| Projects overview          | `dashboard.company.view`; each number its module's rule |
| Workers who need attention | `projects.workforce.view` in that project               |

## Database Impact

None.

## API Requirements

- `GET /dashboard/me` → `{ items, more, today, generatedAt, unavailable }`.
- `GET /dashboard/company?status=&sort=` → `{ totals, projects, charts, generatedAt, unavailable }`.

## UI Requirements

- At 375 px "Needs you now" is visible without scrolling.
- Each item: type in words with an icon, reference, title, project, and "3 days overdue" or the time.
- The overview table scrolls inside itself on narrow desktops, never the page.

## Error Handling

As PLT-46. Without `dashboard.company.view`, `/overview` shows the "no access" page and the link is hidden.

## Notifications

None.

## Audit Requirements

None.

## Acceptance Criteria

- The home screen answers "What needs my attention today?" for each of the 13 roles, using the demo data.
- A worker without tasks sees the calm message, the report button and their links.
- The overview's totals equal the sum of its rows.
- A project manager with two projects sees two rows.

## Test Scenarios

- **Positive:** each item type appears and disappears; several projects; more than 10 items; both languages.
- **Negative:** a permit at another person's step; a colleague's action; a project without `projects.permits.view`; offline; no projects at all.

## Future Improvements

Push alerts; a target per figure; comparing projects by size once hours are recorded (O-338).
