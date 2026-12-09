# T016 — Account, profile and devices

**Phase:** 1 · **Depends on:** T010, T015 · **Requirements:** AUTH-08

## Read first
`AGENTS.md`, `docs/AUTH_AND_PERMISSIONS.md` §5, `docs/API_SPEC.md` §3, `docs/FRONTEND_DESIGN.md` §6.13.

## Goal
Users manage their profile and devices.

## Scope
API:
- `PATCH /me` (`name`, `timezone`; validate IANA timezone), `GET /me/sessions`, `DELETE /me/sessions/:id`, `POST /me/sessions/revoke-others`, `GET /users` (active member directory).
- Session list shows a friendly device label parsed from `user_agent`, country, last used, and a `current` flag. A user can only touch their own sessions (`404` otherwise).
- Revoking calls the `UserDO.disconnectSession` hook (no-op until T041).

Web:
- `/settings/profile` (name, timezone with a searchable select, theme choice).
- `/settings/devices` (list, revoke, "sign out everywhere else" with confirmation, cannot revoke current via this list — use logout).

## Out of scope
Notification settings (T063), admin user management (T017).

## Files you own
`apps/api/src/routes/me-sessions.ts`, `routes/users.ts`, `apps/web/src/routes/(app)/settings/{profile,devices}`.

## Acceptance criteria
- Revoked session returns `401` on its next request.
- Users cannot see or revoke other users' sessions (test with another user's session id → `404`).
- Timezone validation rejects non-IANA values.
- `GET /users` excludes disabled users and returns only `id`, `name`, `avatarUrl`.

## Tests
Integration tests for each endpoint and the ownership checks. Component test for the devices list.
