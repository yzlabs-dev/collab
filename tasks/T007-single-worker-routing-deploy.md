# T007 — Single-Worker routing and deploy config

**Phase:** 0 · **Depends on:** T003, T004 · **Requirements:** NFR

## Read first
`AGENTS.md`, `docs/ARCHITECTURE.md` §1, §6, §11–13, `docs/AUTH_AND_PERMISSIONS.md` §10.

## Goal
One Worker serves the built SPA and the API on the same origin, locally and in production.

## Scope
- Configure Workers Static Assets in `apps/api/wrangler.jsonc`: directory = the web build output, SPA fallback to `index.html`, Worker runs first for `/api/*` only. **Verify the exact option names in current Wrangler docs** and record the doc link in the PR.
- Root script `pnpm build` builds `packages/shared` → `apps/web` → checks the API bundle. `pnpm dev` runs the API (`wrangler dev`) and the web dev server together with the `/api` proxy.
- Middleware that adds the security headers from `AUTH_AND_PERMISSIONS.md` §10 to Worker-served responses. (Static asset responses served directly by the assets layer may need `_headers` file rules. Implement whichever mechanism the platform supports and note the limits.)
- Provision-by-config only: document in a comment which resources must exist (D1, R2, KV, Queues) — creation is done in T073.
- Confirm `/` serves the SPA, deep links like `/projects/abc` fall back to the SPA, and `/api/v1/health` is handled by the Worker.

## Out of scope
Strict CSP tuning for SvelteKit inline scripts (T018), deploy workflow (T073), PWA files (T070).

## Files you own
`apps/api/wrangler.jsonc` (assets section), `apps/web/static/_headers` if used, root `package.json` scripts for `dev` and `build`.

## Acceptance criteria
- With one `pnpm dev` (or documented two-step), opening the app origin shows the SPA shell and the health endpoint works on the **same origin**.
- Direct navigation to a deep link returns the SPA, not a 404.
- A request to an unknown `/api/*` path returns JSON 404, not the SPA.
- Baseline security headers present on API and HTML responses (inspect in a test).

## Tests
Integration test asserting routing behavior and headers using the Workers test pool (assets binding mocked or a built fixture).
