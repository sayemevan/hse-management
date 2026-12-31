# Document module (Sprint 17: PLT-43, US-075 – US-078, US-111, US-112)

The company library and one library per project: files with a category, folder, tags, versions and
access.

| File                    | What it does                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `document.schema.ts`    | Documents, versions, categories, folders, access, followers.                           |
| `document-access.ts`    | The one visibility rule, in code and in SQL.                                           |
| `document-context.ts`   | A library as one person sees it; audit, history and timeline.                          |
| `document.service.ts`   | Upload, list, edit, versions, access, delete and restore.                              |
| `folder.service.ts`     | Folders, three levels.                                                                 |
| `category.service.ts`   | Company categories.                                                                    |
| `document-search.ts`    | The source for global search.                                                          |
| `document-directory.ts` | What other modules may know.                                                           |
| `purge.job.ts`          | Daily `documents.purge`: files of documents deleted 90 days ago.                       |
| `expiry.job.ts`         | Daily `documents.expiry`: reminders 30 and 7 days before and on the last day (US-074). |
| `document.routes.ts`    | `/documents`, `/projects/{id}/documents`, `/document-settings`.                        |

## Rules worth knowing

- **A restricted document doesn't exist** for people who aren't named: 404, no title in lists, counts,
  search, timeline or notifications. Its timeline entries are hidden from everyone.
- **The uploader and document managers** always see it.
- **A stored version never changes** (trigger). Using an old version again adds a new one with the same file.
- **Writes to a deleted document** answer 409 only to people who could change it before, otherwise 404.
- **A document whose folder is gone** shows at the top level.
- **`expires_on` is the last valid day** in the company's time zone. A new date starts the reminders again.
- **File types are checked by content**, not by name. Word and Excel files with macros are refused.
