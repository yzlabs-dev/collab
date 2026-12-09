# T043 — Chat UI core

**Phase:** 4 · **Depends on:** T015, T042 · **Requirements:** CHAT-02, CHAT-03, CHAT-08

## Read first
`AGENTS.md`, `docs/FRONTEND_DESIGN.md` §6.9, §8, §10, `docs/REALTIME_CHAT.md` §4–5, §9.

## Goal
A working chat client: WebSocket manager, channel list, conversation view and composer.

## Scope
- `lib/ws/client.ts`: singleton connection with exponential backoff and jitter (0.5 s → 30 s), 25 s ping, Zod-validated inbound frames, typed event emitter, bounded outbound queue while reconnecting, close-code handling (`4001` → login), `presence.set` based on focus and 60 s inactivity.
- Stores (`channels`, `messages`, `presence`) updated from WS frames and REST. After reconnect: REST backfill with `after=lastKnownId` per active channel until `hasMoreAfter` is false, de-duplicating by id, then refresh the channel list.
- Routes `/chat`, `/chat/[channelId]` (`?around=`), and the project chat tab `/projects/[id]/chat`.
- Channel list groups: DMs, Workspace channels, Projects (collapsible with their channels), Side chats (stub group). Unread/mention badges rendered from `GET /channels` (values update fully in T049). "Browse channels" and "New channel" dialogs, "New DM" picker.
- Conversation: header (name, topic, members), message list (ascending, grouped by author/time, day separators, "Jump to latest", load older on scroll up), edited marker, deleted placeholder, pending and failed states with retry (same `clientMsgId`), message actions (react, edit, delete) with keyboard access.
- Reactions: curated emoji set (~24) plus a text input for any emoji.
- Composer: multi-line, `Enter` to send, `Shift+Enter` newline, draft kept per channel, disabled with explanation in archived channels.
- Markdown rendering via the shared sanitizing renderer from T031 (bold, italic, strike, code, code blocks, links, quotes, lists). Linkify safely.
- Message list uses `role="log"` with polite announcements for new messages in the focused channel (user setting to disable). Typing is not announced.
- Offline banner when the socket is down > 10 s.
- Fill the Home page's "unread chat" slot (placeholder from T029) with the top unread channels.

## Out of scope
Mentions autocomplete (T044), slash commands (T045), attachments (T048), typing/read receipts (T049), side chats (T050).

## Files you own
`apps/web/src/lib/ws/*`, `lib/stores/{channels,messages,presence}.svelte.ts`, `lib/features/chat/*`, `routes/(app)/chat/**`, `routes/(app)/projects/[id]/chat/**`.

## Acceptance criteria
- Two browsers see each other's messages, edits, deletes and reactions live.
- Killing the network and restoring it backfills missed messages with no duplicates and no gaps.
- Failed sends can be retried without creating duplicates.
- Fully keyboard operable (channel list, message actions, composer). Axe clean.
- No raw HTML from message bodies reaches the DOM.

## Tests
Component tests for the list and composer, a mock WS server for client tests (reconnect, backfill, dedupe). Playwright: E2E-05 (basic part).
