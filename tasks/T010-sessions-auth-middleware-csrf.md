# T010 — Sessions, auth middleware, CSRF

**Phase:** 1 · **Depends on:** T005 · **Requirements:** AUTH-07, AUTH-08, AUTH-10

## Read first
`AGENTS.md`, `docs/AUTH_AND_PERMISSIONS.md` §5, §6.1, `docs/DATA_MODEL.md` §2.

## Goal
Server-side sessions, the auth middleware that every protected route uses, and CSRF protection.

## Scope
- `lib/crypto.ts`: `randomToken(bytes)` (base64url), `sha256Hex()`, constant-time compare, HMAC sign/verify helpers (used later by OAuth state).
- `services/sessions.ts`: `createSession(user, request)`, `validateSession(rawToken)` (single query joining user), sliding expiry (update at most once per hour), absolute cap, `revokeSession`, `revokeOthers`, `revokeAllForUser`, `listSessions`.
- `middleware/auth.ts`: loads the cookie `__Host-session` (dev fallback name when `ENVIRONMENT=development`), rejects revoked, expired, or disabled-user sessions with `401`, sets `c.var.user` and `c.var.session`. Role is read from the DB each request.
- `middleware/csrf.ts`: for POST/PUT/PATCH/DELETE require `X-Requested-With: collab` and same-origin `Origin` (or same-origin `Referer` if `Origin` is absent). Otherwise `403 forbidden`.
- `requireAdmin` middleware.
- Cookie helpers with the exact attributes from the spec.
- Hook for T016 to expose session endpoints later. Hook for `UserDO.disconnectSession` (a no-op interface until T041).

## Out of scope
OAuth, invites, rate limiting (T018), session endpoints (T016).

## Files you own
`apps/api/src/lib/crypto.ts`, `services/sessions.ts`, `middleware/{auth,csrf,requireAdmin}.ts`.

## Acceptance criteria
- Raw tokens are never stored or logged. Only the SHA-256 hex is stored.
- Sliding expiry updates `expires_at`/`last_used_at` at most hourly and never beyond the 180-day absolute cap.
- A disabled user's valid-looking session returns `401`.
- A role change in the DB is effective on the next request with no session refresh.
- Mutating requests without the header or with a foreign `Origin` return `403`.

## Tests
Unit tests for crypto helpers. Integration tests for each session and CSRF case in `TESTING_AND_CI.md` §5. Include a test route behind `auth` to exercise the middleware (kept in test code only).
