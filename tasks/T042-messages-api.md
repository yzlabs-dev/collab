# T042 — Messages API

**Phase:** 4 · **Depends on:** T041 · **Requirements:** CHAT-02, CHAT-06 (index side)

## Read first
`AGENTS.md`, `docs/REALTIME_CHAT.md` §3, §5, §9–10, `docs/DATA_MODEL.md` §5, `docs/API_SPEC.md` §10, `docs/AUTH_AND_PERMISSIONS.md` §7.

## Goal
Persisted, ordered, idempotent messaging through `ChannelDO`, over REST and WebSocket.

## Scope
- Migration for `messages`, `message_reactions`, `message_mentions` (table only; parsing in T044), `message_attachments` (table only; used in T048), and FTS5 `messages_fts` with triggers (removed on soft delete). Enable the messages branch in the T034 search service.
- Shared schemas: `SendMessageInput`, `MessageDto` (`deleted` flag clears the body), `MessagePage`, reaction DTOs.
- `ChannelDO.postMessage/editMessage/deleteMessage/setReaction`: membership check, archived-channel and archived-project checks, body validation (≤ 4000 chars after trim, non-empty unless attachments), monotonic ULID, single `db.batch()` write (message + `channels.last_message_id`), idempotency on `(channel, author, clientMsgId)`, then fan-out (`message.created`, `message.updated`, `reaction.updated`) to members' `UserDO`s. Nothing broadcast on write failure.
- Rate limit: 10 messages per 10 seconds per user (`rateLimits.messages`).
- REST routes per `API_SPEC.md` §10: history (`before`, `after`, `around`, `limit`; ascending; `hasMoreBefore/After`), send, edit (author), delete (author, or admin for non-DM), reactions PUT/DELETE (idempotent).
- WS frames `message.send`, `message.edit`, `message.delete`, `reaction.set` wired to the same service methods with `ack`.
- Emit `dm.message` activity for DMs (recipient audience). Mention events come in T044.
- Soft-deleted messages: body not returned, reactions hidden, FTS removed.
- System messages (`kind = 'system'`) creatable only by services.

## Out of scope
Mentions, attachments, commands, polls, typing, read state (T044–T049).

## Files you own
`apps/api/src/services/messages.ts`, `routes/messages.ts`, `do/ChannelDO.ts` message methods, schemas and migration.

## Acceptance criteria
- 50 rapid sends from two clients arrive in one consistent order for everyone.
- Duplicate `clientMsgId` returns the original with no second broadcast.
- D1 failure injection → error ack, no broadcast.
- Non-members and removed members cannot read history or send (`404`).
- `around` returns a window containing the target. `before`/`after` pagination never skips or duplicates.
- Admins cannot read DMs.

## Tests
Integration tests with two WS clients plus REST. Permission suite entries for messages and channels. Search tests for messages.
