# Search module (Sprint 17: PLT-44, US-079 – US-081)

Global search over twelve record types, and each user's saved filters.

| File                      | What it does                                                    |
| ------------------------- | --------------------------------------------------------------- |
| `search.service.ts`       | Asks every source, groups, exact numbers, "more", options.      |
| `saved-filter.service.ts` | Own filters per list, one default, values that no longer exist. |
| `search.routes.ts`        | `/search`, `/me/saved-filters`.                                 |

## Rules worth knowing

- **This module reads no table of another module.** Each module registers a source
  (`src/platform/search`) that applies its own visibility rule. A test compares the results with the
  module's list for all 13 roles.
- **`search_key`** holds the text folded by `normalizeSearchText` (hamza, alef, ta marbuta, diacritics,
  digits). Whoever writes a searchable field writes the key in the same statement.
- **A source that fails** is named in `unavailable`; the others still answer.
- **Voided, cancelled and rejected records** are found by their exact number only, marked.
- **Archived workforce members** are never found here.
