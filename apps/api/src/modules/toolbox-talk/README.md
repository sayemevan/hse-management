# Toolbox talk module (Sprint 14: PLT-37, US-086 – US-090)

Toolbox talks: a company topic library and project talks that copy their topic, record who
attended and collect their signatures, then become read-only once completed.

| File                        | What it does                                                                                                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toolbox-talk.schema.ts`    | Topics, talks, attendees, signatures, risk assessment links, files.                                                                                                                                                                                                 |
| `topic.service.ts`          | Seeds (twelve topics on first use), list, detail, create, update, retire / reactivate, reference file.                                                                                                                                                              |
| `toolbox-talk.service.ts`   | The access rule (`toolboxTalkAccess`, `mayViewTalk`, T-120), loading, DTOs, register and counts, My toolbox talks, create and copy, header and notes, links, attendees, signatures and confirmation, files, transitions (T-115), addenda, actions (T-121), history. |
| `toolbox-talk-context.ts`   | Audit, activity (drafts stay off the project timeline), notifications, places, numbers (T-60 kind `toolbox_talk`, `TBT`), files and storage checks.                                                                                                                 |
| `toolbox-talk-directory.ts` | `ToolboxTalkDirectory` for notification links.                                                                                                                                                                                                                      |
| `toolbox-talk.routes.ts`    | `/toolbox-talk-settings/topics`, the project routes and `/me/toolbox-talks`.                                                                                                                                                                                        |
| `index.ts`                  | Registers the place usage, the action source `toolbox_talk` and the risk assessment usage (`{ module: 'toolbox_talk' }`, nothing to do when a revision is superseded).                                                                                              |

## Rules worth knowing

- **The topic is copied** (T-114): a talk stores the title and key points it was given. Editing
  or retiring the topic later never changes a talk.
- **Completed is final**: the `toolbox_talk_completed_read_only` trigger refuses every update of a
  completed talk except adding an addendum, and the triggers on the child tables refuse every
  insert, update and delete once the talk is completed. A trigger message containing
  "read-only" becomes `409 TOOLBOX_TALK_LOCKED`. Talks and signatures are never deleted.
- **Readiness** (`toolboxTalkReadiness` in `@hse/shared`): a topic with key points, at least one
  person present, nobody left Expected, every person present signed (unless a paper register is
  attached) and the conductor signed. Complete returns `422 TOOLBOX_TALK_INCOMPLETE` with the
  parts.
- **Signatures** are PNG images checked by `platform/signature` (type, at most 200 KB, at most
  600 × 240, enough ink). "Confirmed in the app" (the attendee's own account or the conductor)
  and "unable to sign" (with a reason) have no image. A signature is cleared, never deleted; a
  signed person can't be marked absent (`409 TOOLBOX_TALK_SIGNED`).
- **Who sees a talk** (T-120): drafts only their creator, conductor and `.manage`; started talks
  every `projects.toolbox_talks.view` holder and the attendees. Attendees still need
  `projects.view` to open project routes.
- **Dates** are within 7 days of today in the project time zone; talks are created and run on
  Mobilization, Active and On Hold projects.
