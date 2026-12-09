# T014 — Google OAuth flow

**Phase:** 1 · **Depends on:** T010, T011, T013 · **Requirements:** AUTH-01, AUTH-04, AUTH-05, AUTH-06

## Read first
`AGENTS.md`, `docs/AUTH_AND_PERMISSIONS.md` §3–5, `docs/TESTING_AND_CI.md` §5.

## Goal
Sign in with Google for invitees and returning users, following the exact branching rules in the spec.

## Scope
- `services/oauth/google.ts`: build the authorization URL (PKCE S256, `state`, `nonce`, scopes `openid email profile`, `login_hint` when an invite is present), token exchange, ID token verification (JWKS fetch with caching, `iss`, `aud`, `exp`, `nonce`, `email_verified`).
- Signed short-lived cookie `__Host-oauth` (HMAC via `COOKIE_SIGNING_SECRET`, 10 minutes) holding `state`, `nonce`, `verifier`, `inviteTokenHash?`, `next?` (validated same-origin path only).
- Routes `GET /auth/google/start` and `GET /auth/google/callback` with the branching table in §4.2: invite acceptance, returning user by `sub`, first-time link by email for active users without an identity, otherwise generic `no_access`.
- Invite acceptance in one `db.batch()`: create user (`member`), create identity, mark invite accepted, join `#general` (`joinWorkspaceGeneral` from T011), then create session. Emit `invite.accepted` activity (T019).
- Mismatch handling: don't consume the invite, redirect to `/invite/<token>?error=email_mismatch`.
- Test hooks: honor `GOOGLE_OAUTH_BASE_URL` and `GOOGLE_JWKS_URL` **only** when `ENVIRONMENT` is `test` or `development`.
- Build the OAuth stub in `apps/api/test/oauth-stub` (JWKS + token endpoint + configurable ID token claims), reusable by E2E (T072).
- Redirect targets: `/` on success, `/login?error=<code>` or the invite page on errors. Error codes: `no_access`, `invite_invalid`, `email_mismatch`, `oauth_failed`.
- Update user `name`/`avatar_url` from the Google profile on first link and on each login if empty or changed name is not user-edited (keep simple: set on first link only).

## Out of scope
Rate limiting (T018), login/invite UI (T015).

## Files you own
`apps/api/src/services/oauth/*`, `routes/auth-google.ts`, `apps/api/test/oauth-stub/*`.

## Acceptance criteria
- Every case in `TESTING_AND_CI.md` §5 passes.
- Unverified Google email never creates or links anything.
- Disabled users cannot sign in and get the generic `no_access`.
- An invite is consumed exactly once even under two concurrent callbacks.
- `login_hint` is only sent for valid invites.
- No Google tokens, codes or emails are logged.

## Tests
Full integration suite with the OAuth stub for the table in §4.2 and each security check (state, nonce, expired cookie).
