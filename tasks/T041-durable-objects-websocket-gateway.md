# T041 — Durable Objects and WebSocket gateway

**Phase:** 4 · **Depends on:** T010, T040 · **Requirements:** CHAT-03

## Read first
`AGENTS.md`, `docs/REALTIME_CHAT.md` §2, §4, §9, `docs/ARCHITECTURE.md` §2–5, `docs/AUTH_AND_PERMISSIONS.md` §5, §11.

## Goal
The real-time backbone: `UserDO`, `ChannelDO`, the authenticated WebSocket endpoint, and the typed protocol. No message persistence yet beyond a stub.

## Scope
- `packages/shared/src/ws/`: Zod discriminated unions for all client→server and server→client frames from §4 (include all frames, even for features built later, so the protocol is stable), close codes, and a `parseFrame` helper.
- `apps/api/src/do/UserDO.ts` using the **WebSocket Hibernation API**: accept sockets, per-socket attachment `{ connId, sessionId, deviceLabel, state, lastActiveAt }`, presence computation (active/idle/offline), `ping`/`pong`, frame validation and routing, `disconnectAll()`, `disconnectSession(id)` (sends `session.revoked`, closes `4001`), `hasActiveClient()`, `send(frame)`.
- `apps/api/src/do/ChannelDO.ts`: skeleton with cached member list (TTL 60 s), `invalidateMembers()`, `evict(userId)`, and `broadcast(frame, { exceptUserId? })` that fans out to members' `UserDO`s. Message methods are stubs returning `not_implemented` (T042).
- Declare DO classes and migrations in `wrangler.jsonc` using SQLite-backed classes. **Verify the current migration syntax.**
- Route `GET /ws`: validate session through the auth middleware, check `Origin` equals `APP_ORIGIN` (`4003` / `403` on mismatch), forward the upgrade to `USER_DO` with trusted headers (`x-user-id`, `x-session-id`, `x-user-role`). The DOs reject requests lacking these headers.
- Implement the hooks left as no-ops by earlier tasks: `UserDO.disconnectSession`/`disconnectAll` from sessions and admin disable flows, `ChannelDO.invalidateMembers` from membership changes, `channel.removed` delivery to removed users.
- Send `ready` with the presence snapshot after upgrade. Presence change fan-out between `UserDO`s (direct, ≤ 10 users).
- A tiny WS test client in `apps/api/test/helpers/ws.ts` used by later tasks.

## Out of scope
Message persistence, typing relays and read receipts (T042, T049), client code (T043).

## Files you own
`apps/api/src/do/*`, `routes/ws.ts`, `packages/shared/src/ws/*`, `apps/api/test/helpers/ws.ts`, DO config in `wrangler.jsonc`.

## Acceptance criteria
- Unauthenticated or bad-`Origin` upgrades are refused.
- Two devices for one user both receive frames sent to that user.
- Revoking a session closes exactly that session's socket with `4001` after sending `session.revoked`.
- Hibernation works: the socket attachment survives DO eviction in tests (simulate where possible).
- All inbound frames are validated. Oversized (>64 KB) or invalid frames close with `4002`.

## Tests
Integration tests using the WS test client: handshake, presence transitions, multi-device, revoke, invalid frames, eviction hook.
