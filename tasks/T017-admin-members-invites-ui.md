# T017 — Admin members and invites UI

**Phase:** 1 · **Depends on:** T013, T015 · **Requirements:** ROL-02, AUTH-09, AUTH-02, AUTH-03

## Read first
`AGENTS.md`, `docs/AUTH_AND_PERMISSIONS.md` §6.2 (rules 9–10), §11, `docs/API_SPEC.md` §4, `docs/FRONTEND_DESIGN.md` §6.13.

## Goal
Admins invite people and manage members from the portal.

## Scope
API:
- `GET /admin/users`, `PATCH /admin/users/:id` (`role?`, `status?`) with the last-admin guard (`409 last_admin`).
- Disabling: set status, revoke all sessions (`revokeAllForUser`), call `UserDO.disconnectAll` hook (no-op until T041), disable push subscriptions when that table exists. Re-enabling restores sign-in.
- Emit `user.role_changed|disabled|enabled` activity events (T019).

Web (`/admin/members`, `/admin/invites`):
- Members table: name, email, role, status, last login. Actions with confirmation dialogs: promote, demote, disable, enable. Show clear error for last-admin.
- Invites: form (email), list with status chips, resend, revoke, and the latest email status from `GET /admin/email-log`. Copy-link is **not** offered (the raw token is never retrievable).
- Admin nav items visible only to admins.

## Out of scope
Project membership (T025).

## Files you own
`apps/api/src/routes/admin-users.ts`, `services/users-admin.ts`, `apps/web/src/routes/(app)/admin/{members,invites}`, `lib/features/admin/*`.

## Acceptance criteria
- A member calling admin endpoints gets `403`. Admin routes are hidden for members and redirect.
- The last active admin cannot be demoted or disabled (API and UI messaging).
- Disabling a user revokes their sessions immediately (their next request is `401`).
- UI is keyboard accessible and announces results via the toast live region.

## Tests
Integration tests for guards and session revocation. Component tests for the tables and dialogs. Playwright test: admin invites → email appears in fake provider log → resend → revoke.
