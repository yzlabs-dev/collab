# T013 — Invite API

**Phase:** 1 · **Depends on:** T010, T012 · **Requirements:** AUTH-02, AUTH-03

## Read first
`AGENTS.md`, `docs/AUTH_AND_PERMISSIONS.md` §3, `docs/API_SPEC.md` §3–4.

## Goal
Admins can create, list, resend and revoke invites. Invitees' links can be validated publicly.

## Scope
- Shared schemas: `CreateInviteInput`, `InviteDto`, `InviteCheckDto` in `packages/shared`.
- `services/invites.ts`: create (normalize email, reject existing user or open invite with `409`), token generation and hashing, resend (rotate token, extend expiry, cap 5/day), revoke, list with derived `status` (`open|accepted|expired|revoked`), `validateToken(raw)` returning the invite or `null`.
- Routes: `GET /auth/invites/:token` (public), `GET/POST /admin/invites`, `POST /admin/invites/:id/resend`, `DELETE /admin/invites/:id`, `GET /admin/email-log`.
- Creating or resending enqueues the `invite` email job (T012) and sets `last_sent_at`/`send_count`.
- The public check returns identical `invite_invalid` for unknown, expired, revoked and accepted tokens, and a masked email (`m***@gmail.com`) for valid ones.
- Emit activity events `invite.created|revoked` via the T019 helper **if it exists**; otherwise leave a clear single-line TODO referencing T019. (T019 should merge first when possible.)

## Out of scope
Accepting the invite (T014), UI (T017).

## Files you own
`apps/api/src/services/invites.ts`, `routes/invites.ts`, `routes/admin-invites.ts`, shared invite schemas.

## Acceptance criteria
- Raw token appears only in the email job payload and is never stored or logged.
- A resend invalidates the old link immediately.
- Non-admins get `403` on admin routes. Unauthenticated get `401`.
- Cannot create two open invites for one email. Can create a new one after revoke.
- Expiry is exactly 7 days from the last send.

## Tests
Integration tests for every rule above, including masked email format and token invalidation after resend. Permission tests per `TESTING_AND_CI.md` §4 for admin routes.
