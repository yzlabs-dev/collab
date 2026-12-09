# T044 — Mentions

**Phase:** 4 · **Depends on:** T043 · **Requirements:** CHAT-04

## Read first
`AGENTS.md`, `docs/REALTIME_CHAT.md` §6, `docs/API_SPEC.md` §10 (`/mentions/*`), `docs/AUTH_AND_PERMISSIONS.md` §9, `docs/NOTIFICATIONS_AND_EVENTS.md` §3.

## Goal
End-to-end mentions: tokens, server validation, resolution endpoints, autocomplete and chips.

## Scope
Shared:
- Extend `packages/shared/src/mentions.ts` (parser from T023): token build/parse for `user`, `all`, `task`, `milestone`, `document`, `note`, plus `validateMentions(context)` rules table used by both server and client.

API:
- Validation at send/edit time per §6 (user must be a channel member; `all` needs ≥ 2 members and not DMs; item mentions only where every channel member can read the item — public items of the project in project channels, the parent in side chats, none in workspace channels and DMs). Violations → `422` with the offending tokens in `details`.
- Write `message_mentions` rows (replace on edit). Emit `message.mention` activity events (`user` audience per recipient, `@all` expanded to all other members).
- `POST /mentions/resolve` (batch ≤ 100, viewer-permission aware: `accessible: false` with no label if unreadable) and `GET /mentions/search` (`q`, `channelId`, `types`) returning only candidates that would pass validation for that channel.
- Reuse the same validator for task comments (T023) — update that service to call it.

Web:
- Composer `@` popover (combobox ARIA, `aria-activedescendant`, 150 ms debounce): users first, then items grouped by type, `@all` option. Inserts tokens, shows chips in the composer.
- Chip rendering in messages and comments via a batched, cached resolve call; inaccessible tokens render as "Private item". Chips link to the item.
- Highlight messages that mention the current user.

## Out of scope
Notifications themselves (T060 consumes the activity events). Mentions inside notes.

## Files you own
`packages/shared/src/mentions.ts`, `apps/api/src/services/mentions.ts`, `routes/mentions.ts`, `apps/web/src/lib/features/chat/mentions/*`.

## Acceptance criteria
- A private task token in a project channel is rejected. A task from another project is rejected. Valid public tokens are accepted.
- Autocomplete never suggests anything the validator would reject.
- Resolve never returns labels for items the viewer cannot read.
- Editing a message to remove a mention removes the `message_mentions` row but doesn't retract earlier events.
- Keyboard: arrows, Enter, Esc work in the popover. Screen readers announce result count.

## Tests
Unit tests for the validator matrix. Integration tests for all endpoints with several actors. Component tests for the popover and chips. E2E-05 extension.
