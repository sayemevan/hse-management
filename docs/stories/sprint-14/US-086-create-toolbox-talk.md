# US-086 — Create Toolbox Talk

| Field    | Value                                                                                                                                    |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Epic     | Epic 09 — Toolbox Talk (Doc 24; numbered per O-233, Doc 24 "US-064")                                                                     |
| Priority | Must                                                                                                                                     |
| Status   | Approved                                                                                                                                 |
| Sources  | Product Book Doc 24 "Toolbox Talk Templates", "Create Meeting", "Select Topic"; Master Rules "Master Data"; T-116 – T-118; O-234 – O-236 |

## Business Goal

Starting the day's briefing takes under a minute: the conductor picks a prepared topic with its key points in the crew's language, and the talk is tied to the project, place and the risk assessment of the day's work.

## User Story

As a **Supervisor**, I want to create a toolbox talk from a prepared topic for today's crew and place, so that I can brief the crew on the right hazards without writing the content myself.

## Description

### Topic library (O-234)

`toolbox_talks.settings.manage` holders manage the company's **topics**: title and key points in English and Arabic, category, duration, optional reference PDF, active / retired. Up to 200 per company. Retiring hides a topic from the New sheet; past talks keep their copy (T-117). Topics are never deleted once used.

### Seeded topics (O-235)

Created on first use with `seed_key`, both languages. Proposed English key points (Arabic translations supplied in the seed for PO review):

| Topic                                   | Category         | Key points (English)                                                                                                                                                                                                |
| --------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Working at height                       | Work at height   | Use a harness with two lanyards above 1.8 m · Check the scaffold tag is green before use · Never stand on guardrails · Keep tools tethered · Report damaged edge protection · Stop work in high wind                |
| Hot work and fire prevention            | Hot work         | Work only with an active hot work permit · Remove combustibles within 11 m · Extinguisher within reach · Fire watch during and 30 minutes after work · Screen sparks from others · Know the nearest alarm point     |
| Heat stress and hydration               | Health & welfare | Drink water every 15–20 minutes, even if not thirsty · Rest in shade during breaks · Know the signs: headache, dizziness, confusion · Use the buddy system · Report symptoms at once · Midday work ban hours apply  |
| Manual handling                         | Manual handling  | Plan the lift and the route · Keep the load close, bend the knees · Don't twist while carrying · Get help or a mechanical aid above 25 kg · Clear the path first                                                    |
| Lifting operations and banksman signals | Lifting          | Only the appointed banksman signals · Stay out from under the load · Check the lift plan and the rigging · Tag lines on long loads · Stop if wind exceeds the limit · Exclusion zone kept clear                     |
| Excavation and trench safety            | Excavation       | Never enter an unsupported trench deeper than 1.2 m · Spoil 1 m back from the edge · Ladder within 7.5 m · Barriers around every opening · Check for services before digging · Inspect after rain                   |
| Electrical safety and isolation         | Electrical       | Only authorised electricians work on circuits · Lock out, tag out, test before touch · Inspect cables and plugs before use · Use RCD-protected supply · Keep cables off wet ground · Report damaged equipment       |
| Confined space awareness                | Confined space   | Never enter without a confined space permit · Gas test before and during entry · Attendant outside at all times · Rescue plan in place · Don't enter to rescue — raise the alarm                                    |
| PPE — correct use and care              | PPE              | Wear the PPE the task requires · Check it before each use · Replace damaged or expired PPE — ask the store · Helmets: chin strap on at height · Hearing protection in signed zones · Store PPE clean and dry        |
| Housekeeping and slips, trips and falls | General          | Keep walkways clear · Clean up spills at once · Stack materials safely · Cover or barricade openings · Bin waste daily · Report poor lighting                                                                       |
| Mobile plant and vehicle movement       | General          | Use marked pedestrian routes · Make eye contact with operators · Never walk behind reversing plant · Wear hi-vis at all times · Banksman for reversing · Keep to site speed limits                                  |
| Emergency procedures and muster points  | Emergency        | Know your muster point · Alarm sound and what it means · Stop work and go when the alarm sounds · Don't use lifts · Report to your supervisor at the muster point · First aiders and emergency numbers on the board |

### New toolbox talk (O-236)

From the project tab **New**: choose a **topic** (by category, search, both languages), or **Free topic** (title 3–120 and 1–15 key points), or **Copy** an earlier talk of the project (topic, place, crew text, additional topics; not attendance, notes, files or signatures). Then the header:

- **Date** (today by default; −7 to +7 days) and **start time** (company time zone, shown with the zone), optional **duration** (5–120 minutes; default from the topic);
- **Place**: Area, Location, Work Zone (all optional; T-38 picker);
- **Conductor**: a project user, default the creator; must hold `.conduct` on the project;
- **Shift** (Day / Night / Other), **crew / work activity** (0–200);
- **Additional topics** (0–3 lines, 3–200 each);
- **Assessments briefed** (0–3, T-118): picker of approved, usable revisions of the project.

The talk is created as **Draft** with its number. The header can be edited until Completed (not the project).

## Actors

Conductors (`.conduct`), topic managers (`toolbox_talks.settings.manage`).

## Preconditions

- The project accepts records or is On Hold (O-181).
- At least one active topic, or the free topic option.

## User Flow

1. Supervisor → RMX-02 → Toolbox talks → **New** → category Health & welfare → "Heat stress and hydration".
2. Date today, 06:45 AST, Building A, crew "Block A steel erection", additional topic "Crane lift at 10:00 — stay clear of Zone C".
3. Links JSA RMX-02-RA-0001 Rev 0 → **Create** → RMX-02-TBT-0031 (Draft, "Planned for 06:45").

## Functional Requirements

The system shall:

1. Let `toolbox_talks.settings.manage` holders create, edit, retire and reactivate topics in both languages; refuse the 201st topic.
2. Seed the twelve topics once per company on first use.
3. Create a talk from a topic (copying its title and key points), a free topic, or a copy of an earlier talk.
4. Validate the date range, the conductor's permission, the place and the risk assessment links.
5. Show only active topics to conductors.

## Validation Rules

Title 3–120; key points 1–15, 3–300 each; at least one language per text, both recommended (the page shows "Arabic missing" as a hint); duration 5–120; date ±7 days; crew text ≤ 200; additional topics ≤ 3, 3–200; links ≤ 3; reference file PDF ≤ 10 MB.

## Permission Rules

Topics: `toolbox_talks.settings.manage`. Create: `projects.toolbox_talks.conduct`. Active topics are readable by everyone who holds `.conduct` on any project.

## Database Impact

`toolbox_talk_topic` (title_en, title_ar, key_points JSON, category, duration_minutes, reference_file_id, status, seed_key, created/updated by/at); `toolbox_talk` (topic_id, topic_title JSON, topic_points JSON, header columns); `toolbox_talk_risk_assessment`.

## API Requirements

- `GET`, `POST /api/v1/toolbox-talk-settings/topics`; `GET`, `PATCH …/topics/{id}`; `POST …/{id}/retire`, `…/reactivate`, `…/file`.
- `GET /api/v1/projects/{projectId}/toolbox-talk-topics?category=&search=`.
- `POST /api/v1/projects/{projectId}/toolbox-talks` `{ topicId | freeTopic | copyFrom, date, startTime, … }`.
- `PATCH …/toolbox-talks/{id}`; `PUT …/toolbox-talks/{id}/risk-assessments`.

## UI Requirements

- New sheet: categories as chips, topic cards with the first two key points; search in either language.
- Topic editor: English and Arabic side by side from 1,024 px, tabs on a phone; Arabic fields `dir="rtl"`.
- The talk page shows the key points in large text ("read aloud" view) in the user's language with a switch to the other language (crews often need both).

## Error Handling

| Case                           | Response                                        |
| ------------------------------ | ----------------------------------------------- |
| Date outside ±7 days           | `422 TOOLBOX_TALK_DATE_OUT_OF_RANGE`            |
| Retired topic                  | `409 TOOLBOX_TALK_TOPIC_INACTIVE`               |
| 201st topic                    | `409 TOOLBOX_TALK_TOPIC_LIMIT`                  |
| Conductor without `.conduct`   | `422 VALIDATION_FAILED` (field conductor)       |
| Unusable or other-project link | `422 VALIDATION_FAILED` (field riskAssessments) |

## Notifications

None at creation.

## Audit Requirements

`toolbox_talk_topic.created`, `.updated`, `.retired`, `.reactivated`; `toolbox_talk.created`, `.updated`, `.risk_assessments_changed`.

## Acceptance Criteria

- Editing a topic after a talk was created from it doesn't change the talk's title or key points.
- Seeds appear once, in both languages.
- A talk can be created with a free topic without any library topic.
- Only approved, usable assessments of the same project can be linked.

## Test Scenarios

- **Positive:** topic CRUD and retire; seeds once; create from a topic, a free topic, a copy; link an assessment; edit the header.
- **Negative:** 201st topic; retired topic; date +8 days; conductor without permission; link from another project; link a superseded revision; Worker creating; read-only company.

## Future Improvements

Topic suggestions from the day's permits and assessments; a vendor topic library; topic attachments in more formats; scheduling recurring talks.
