# US-077 — Preview Documents

| Field    | Value                                                                     |
| -------- | ------------------------------------------------------------------------- |
| Epic     | Epic 12 — Documents (Doc 14); Epic 14 (Doc 29)                            |
| Priority | Must                                                                      |
| Status   | Approved                                                                  |
| Sources  | Doc 29 "File Preview"; Master Rules "Secure Download"; T-49; O-313, O-319 |

## Business Goal

People check a document on site in seconds without filling their phone with copies.

## User Story

As a **Supervisor**, I want to look at a document before I download it, so that I know it is the right one.

## Description

The **document page** shows title, number, category, folder, tags, description, version, size, who and when, and the preview:

| Type            | Preview                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------- |
| JPEG, PNG, WebP | On the page, with zoom                                                                        |
| PDF             | On the page where the browser can show PDF inside a page; otherwise **Open PDF** in a new tab |
| Word, Excel     | No preview: "Word files can't be shown here" with **Download**                                |

Word and Excel aren't sent to an outside viewer, because that would give the file to another company.

The preview loads when asked for on a phone, and at once on a desktop if the file is under 5 MB. Files are read with the user's sign-in; there is no address that works without it.

## Actors

Everyone who may view the document.

## Preconditions

- `documentAccess.view`; online.

## User Flow

1. A Supervisor opens **Site layout** → **Show preview** → zooms in on Gate 3.

## Functional Requirements

The system shall:

1. Check access on every file request, not only when the page opens.
2. Send files with their stored type, `X-Content-Type-Options: nosniff` and `private, no-store`.
3. Preview any version the reader may see (US-111).
4. Record a view of a restricted document (O-319), once per person, version and hour.

## Validation Rules

None.

## Permission Rules

`documentAccess.view`.

## Database Impact

None beyond PLT-43.

## API Requirements

- `GET L/{id}/versions/{versionId}/content` with `ETag`.

## UI Requirements

- The page works at 375 px; the preview never makes the page scroll sideways.
- Images have the title as their text alternative. The PDF frame has a title and a link to open it separately.
- While loading: progress in words. On failure: the reason and **Try again**.

## Error Handling

| Case                                  | Response                              |
| ------------------------------------- | ------------------------------------- |
| No access any more                    | `404`; the page shows "Not available" |
| Files removed after the recovery time | `404`                                 |
| Offline                               | "Documents need a connection."        |

## Notifications

None.

## Audit Requirements

`document.viewed` for restricted documents only.

## Acceptance Criteria

- A PDF and an image open at 375 px in Arabic and English.
- The file address opened without signing in gives no file.
- After the reader loses access, the next request is refused.

## Test Scenarios

- **Positive:** each type; an old version; `304` with `ETag`.
- **Negative:** version id of another document; restricted document; another company; signed out.

## Future Improvements

Word and Excel preview; notes on a drawing.
