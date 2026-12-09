# T048 — Chat attachments and DM sharing

**Phase:** 4 · **Depends on:** T032, T042 · **Requirements:** CHAT-02, DOC-05

## Read first
`AGENTS.md`, `docs/AUTH_AND_PERMISSIONS.md` §8, `docs/API_SPEC.md` §9–10, `docs/DECISIONS.md` O5, `docs/FRONTEND_DESIGN.md` §6.9.

## Goal
Attach files to messages and share documents into DMs.

## Scope
API:
- Extend `SendMessageInput` handling (REST and WS) with `attachmentFileIds` (files uploaded via `POST /files` by the sender, unattached, max 10) and `shareDocumentIds` (documents the sender can read; **DM channels only** — reject in other kinds with `422`).
- Writing attachments: one `message_attachments` row per file in the same `db.batch()` as the message. For shared documents set `document_id` and reference the document's file. The original document's visibility and row are untouched.
- Complete `canReadFile` (T032) with the message-attachment branch: message not deleted AND actor in `channel_members`. Deleting a message revokes the grant. Soft-deleting a document does not break an existing attachment grant.
- `MessageDto.attachments`: `{ fileId, name, mimeType, sizeBytes, previewable }`.
- Orphan cron (T032) must not delete files referenced by attachments.
- Private documents shared into a DM: the other participant can read **only** through the attachment (document endpoints still `404`).

Web:
- Composer: attach button, drag-and-drop and paste, per-file progress and cancel, previews of pending attachments with remove, validation errors inline. In DMs, "Share a document" picker listing documents the user can read (project and personal).
- Messages render image thumbnails (via preview endpoint) and file chips with download.

## Out of scope
Attachments in task comments or notes.

## Files you own
`apps/api/src/services/attachments.ts`, `services/files.ts` (attachment branch only), `apps/web/src/lib/features/chat/attachments/*`.

## Acceptance criteria
- Permission tests 7 in `TESTING_AND_CI.md` §4 pass exactly.
- Another user's `fileId` or an already-attached file cannot be attached.
- After message deletion, the other participant gets `404` for the file.
- Uploads obey the 25 MB limit and type denylist.

## Tests
Integration tests per criterion with three actors. Component tests for attachment UI. Playwright: E2E-07 DM sharing part.
