# US-078 — Download Documents

| Field    | Value                                                           |
| -------- | --------------------------------------------------------------- |
| Epic     | Epic 12 — Documents (Doc 14); Epic 14 (Doc 29)                  |
| Priority | Must                                                            |
| Status   | Approved                                                        |
| Sources  | Doc 29 "Download"; Master Rules "Secure Download"; O-318, O-319 |

## Business Goal

People can use a document outside the app, and the company knows who took a copy.

## User Story

As a **Site Engineer**, I want to download a document, so that I can print it or use it without a connection.

## Description

**Download** is on the document page, in the list's menu and beside each version. The file is saved as `{number} {title} v{version}.{ext}`, for example `RMX-02-DOC-0007 Lifting method statement v2.pdf`, so a printed or forwarded copy says which version it is.

Every download is recorded (O-319). The document page shows `.manage` holders **Downloads**: who, which version and when, for the last 12 months.

If a newer version exists, downloading an old one asks: "This is version 1. The current version is 3." with **Download the current version** and **Download version 1**.

## Actors

Everyone who may view the document.

## Preconditions

- `documentAccess.view`; online.

## User Flow

1. Opens the method statement → **Download** → the phone saves the file.

## Functional Requirements

The system shall:

1. Send the file exactly as uploaded; the checksum is the same.
2. Send `Content-Disposition: attachment` with a safe ASCII name and the full name in `filename*` (UTF-8), so Arabic titles are kept.
3. Record the download before sending the file.
4. Allow downloads in read-only mode and on archived projects.

## Validation Rules

Characters that file systems refuse are replaced in the name; it is cut to 150 characters.

## Permission Rules

`documentAccess.view`; the list of downloads needs `.manage`.

## Database Impact

None: downloads are read from the audit log.

## API Requirements

- `GET L/{id}/versions/{versionId}/content?download=true`.
- `GET L/{id}/downloads`.

## UI Requirements

- The button names the type and size: "Download PDF, 2.4 MB".

## Error Handling

As US-077.

## Notifications

None.

## Audit Requirements

`document.downloaded` with version and access.

## Acceptance Criteria

- An Arabic title gives a readable Arabic file name.
- The downloaded file equals the uploaded one, byte for byte.
- A manager sees the download with name and time; a Worker doesn't see the list.

## Test Scenarios

- **Positive:** Arabic and long titles; an old version; read-only company; archived project.
- **Negative:** no access; quotes and line breaks in the title; another company.

## Future Improvements

Several documents as one ZIP; a "printed copy, check the current version" stamp on PDFs.
