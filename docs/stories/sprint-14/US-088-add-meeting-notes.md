# US-088 — Add Meeting Notes

| Field    | Value                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------ |
| Epic     | Epic 09 — Toolbox Talk (Doc 24; numbered per O-233, Doc 24 "US-066")                                   |
| Priority | Must                                                                                                   |
| Status   | Approved                                                                                               |
| Sources  | Product Book Doc 24 "Meeting Notes", "Photos & Attachments", "Conduct Discussion"; T-121; O-244, O-246 |

## Business Goal

The record shows not only that a talk happened but what the crew said — the questions and concerns raised — and the follow-up actions they led to, with photos as evidence.

## User Story

As a **Safety Officer**, I want to record what was discussed and the concerns raised during the talk, with photos, so that issues are followed up and the briefing is evidenced.

## Description

On **Draft and In progress** talks, editors fill:

- **Discussion notes** (0–4,000): what was covered beyond the key points.
- **Questions and concerns raised** (0–20 items, each 3–500): e.g. "Water cooler at Zone C is empty". Each item can be marked **Answered in the meeting** (with an answer, 0–500) or **Follow up**; a Follow-up item offers **Raise action** (T-121) which pre-fills the action title and links the action to the talk; the item shows the action number once raised.
- **Key points covered**: each copied key point can be ticked as covered (optional; all ticked by default when the talk starts).
- **Files** (O-246): photos of the meeting and attachments (JPEG, PNG, WebP, PDF; 10 MB each; 20 per talk), each with an optional caption (0–200) and a kind: **Photo**, **Attachment**, **Paper register** (US-089). Removable until Completed.

Notes save with the talk's `version`; the page autosaves after 2 seconds of no typing and on leaving a field.

After completion, notes and files are read-only; `.manage` holders can add an **addendum** (O-244, US-090).

## Actors

Editors (conductor, creator, `.manage`); action creators (`projects.actions.create`).

## Preconditions

- Talk in Draft or In progress.

## User Flow

1. During the talk the Safety Officer types two concerns: "Water cooler at Zone C is empty" (Follow up) and "Is the 12:00–15:00 ban in force this week?" (Answered: "Yes, until 15 September" — answer text).
2. Takes two photos of the briefing and uploads them.
3. Taps **Raise action** on the water cooler item → action RMX-02-ACT-0108 assigned to the Site Engineer, due today; the item shows the number.

## Functional Requirements

The system shall:

1. Save discussion notes, questions with answers or follow-up flags, and covered key points on Draft and In progress talks.
2. Let action creators raise an action from a follow-up item, linking it to the talk and the item.
3. Store files in category `toolbox_talk_file` with kind and caption, within the limits.
4. Refuse notes and file changes on Completed and Cancelled talks.

## Validation Rules

Notes ≤ 4,000; questions ≤ 20, 3–500, answers ≤ 500; captions ≤ 200; 20 files, 10 MB, allowed types checked by content (file service).

## Permission Rules

Editors write; readers read; `projects.actions.create` to raise an action.

## Database Impact

`toolbox_talk`: `discussion_notes`, `questions` (JSON array with key, text, state, answer, action id), `covered_points` (JSON). `toolbox_talk_file`: talk id, file id, kind, caption, added by/at, removed at/by.

## API Requirements

- `PATCH /api/v1/projects/{projectId}/toolbox-talks/{id}` `{ version, discussionNotes?, questions?, coveredPoints? }`.
- `POST …/toolbox-talks/{id}/files` (multipart, `kind`, `caption`); `DELETE …/files/{fileId}`; `GET …/files/{fileId}`.
- `POST …/toolbox-talks/{id}/actions` `{ …action, questionKey? }`.

## UI Requirements

- Questions as a list with "Answered" / "Follow up" in words; Raise action button only on Follow up items.
- Camera capture on phones (`accept="image/*" capture`); thumbnails with captions.
- Autosave indicator ("Saved 06:58").

## Error Handling

| Case                        | Response                                           |
| --------------------------- | -------------------------------------------------- |
| 21st file                   | `409 TOOLBOX_TALK_FILE_LIMIT`                      |
| File too large / wrong type | `422 FILE_TOO_LARGE` / `422 FILE_TYPE_NOT_ALLOWED` |
| Stale version               | `409 CONFLICT`                                     |
| Talk locked                 | `409 TOOLBOX_TALK_LOCKED`                          |
| Storage limit reached       | `409 PLAN_LIMIT_REACHED` (storage)                 |

## Notifications

The action engine's own notifications when an action is raised.

## Audit Requirements

`toolbox_talk.notes_updated`, `toolbox_talk.file_added`, `.file_removed`, `toolbox_talk.action_raised` (question key).

## Acceptance Criteria

- Notes and files can't change after completion — route and SQL.
- An action raised from a question is linked to the talk and shown on the item and the talk page.
- File limits follow O-246.

## Test Scenarios

- **Positive:** save notes and questions; tick covered points; upload and remove a photo; raise an action from a question; stale version reload.
- **Negative:** 21st file; wrong type; edit after Completed; remove a file after Completed; non-editor; read-only company.

## Future Improvements

Voice notes (Doc 24 out of scope: transcription); photo annotation; questions shared to the next day's talk.
