# T018 — Rate limiting and security headers

**Phase:** 1 · **Depends on:** T010 · **Requirements:** AUTH-10

## Read first
`AGENTS.md`, `docs/AUTH_AND_PERMISSIONS.md` §10, `docs/ARCHITECTURE.md` §13.

## Goal
Rate limits on sensitive endpoints and a strict-as-possible CSP for the SvelteKit static output.

## Scope
- `middleware/rateLimit.ts`: configurable limiter keyed by user id or client IP (use the platform-provided connecting IP header). Implement with a Workers rate limiting binding or KV counters. **Verify what is available and record the choice.** Returns `429 rate_limited` with `Retry-After`.
- Apply the limits table in `AUTH_AND_PERMISSIONS.md` §10 to the existing routes. Future tasks apply the limiter to their own routes by importing the middleware with named presets (`rateLimits.auth`, `.invite`, `.messages`, `.upload`, `.default`). Export all presets now.
- Security headers middleware finalization. Determine what SvelteKit's static build needs for its inline bootstrap script (hash-based CSP or equivalent) and generate the CSP accordingly at build time. Keep `script-src` free of `unsafe-inline`. Document findings.
- Ensure `connect-src` includes `wss://` for the app host (derive from `APP_ORIGIN`).
- Confirm cookies and CSP work together in the local dev setup.

## Out of scope
WebSocket rate limiting (T041/T042 use the presets).

## Files you own
`apps/api/src/middleware/{rateLimit,securityHeaders}.ts`, build-time CSP script in `apps/web`.

## Acceptance criteria
- 21st request to an auth-start endpoint in a minute from one IP returns `429` with `Retry-After`.
- Limits are per-user for authenticated routes and don't affect other users.
- The built SPA loads in a real browser (Playwright) with the CSP enforced and zero CSP violations in the console.
- No `unsafe-inline` for scripts.

## Tests
Integration tests with an injectable clock for window behavior. Playwright test asserting no CSP violation reports.
