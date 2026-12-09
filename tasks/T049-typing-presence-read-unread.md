# T049 — Typing, presence, read receipts, unread

**Phase:** 4 · **Depends on:** T043 · **Requirements:** CHAT-03

## Read first
`AGENTS.md`, `docs/REALTIME_CHAT.md` §2, §4–5, `docs/DATA_MODEL.md` §5, `docs/FRONTEND_DESIGN.md` §6.9.

## Goal
Live typing indicators, presence, read pointers with "seen by", and accurate unread and mention counts.

## Scope
API/DO:
- `ChannelDO.typing(actorId, state)` relays `typing` frames only to members with live sockets. Never persisted. Ignore if the actor isn't a member.
- `ChannelDO.markRead(actorId, messageId)`: monotonic update of `channel_members.last_read_message_id` (never backwards, message must belong to the channel), broadcast `read.updated`, send `unread.updated` to the actor's `UserDO`. REST `POST /channels/:id/read` uses the same path.
- Unread logic in `GET /channels`: `unreadCount` (non-deleted, not mine, `id > last_read`) and `mentionCount` (via `message_mentions` for me or `@all`), capped at 99 for display (return real counts).
- Marking a channel read also marks related `mention` notifications read once T060 exists. Implement through an interface `onChannelRead(userId, channelId, messageId)` with a no-op default that T060 implements.
- Presence: ensure `presence.updated` fan-out and `ready` snapshot work for ≥ 3 users. Sockets in `idle` state show as idle.

Web:
- Typing indicator line ("Maria is typing…", "3 people are typing") with 5 s expiry, client throttle of one `start` per 3 s, `stop` on blur or send.
- Presence dots on avatars (shape/label in addition to color: tooltip "Online/Away/Offline" and a visually hidden text).
- Send `read` when the channel is visible, the window is focused and the newest message is in view. Unread divider in the list. Badges in the channel list and the document title / app badge count.
- "Seen by" avatars at the last-read position for DMs and channels with ≤ 10 members.

## Out of scope
Per-message delivery receipts, notification delivery.

## Files you own
`apps/api/src/do/ChannelDO.ts` (typing/read methods), `services/readState.ts`, `apps/web/src/lib/features/chat/{typing,presence,read}*`.

## Acceptance criteria
- Read pointer never moves backwards, including with concurrent devices.
- Typing indicators vanish within 5 s of the last `start` and never appear for yourself.
- Unread and mention counts match a recomputation from the database in tests (including deleted messages and own messages).
- Presence transitions active → idle → offline follow the 60 s rules.

## Tests
Integration tests with multiple WS clients for each rule, unit tests for count queries, component tests for the typing and seen-by UI.
