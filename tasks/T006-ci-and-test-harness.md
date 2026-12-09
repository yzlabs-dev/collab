# T006 — CI pipeline and test harness

**Phase:** 0 · **Depends on:** T003, T004 · **Requirements:** NFR

## Read first
`AGENTS.md`, `docs/TESTING_AND_CI.md` (all).

## Goal
CI that runs lint, types, tests, OpenAPI diff, build and E2E on every PR, and test harnesses ready for later tasks.

## Scope
- `.github/workflows/ci.yml` with the jobs in `TESTING_AND_CI.md` §8 (`lint-typecheck`, `test`, `openapi`, `build`, `e2e`). Cache the pnpm store. Upload coverage and Playwright traces as artifacts.
- Vitest configured in `apps/api` with the Cloudflare Workers pool and in `apps/web` with jsdom (or happy-dom) and Testing Library. Shared Vitest base config where sensible.
- Playwright configured in a root `e2e/` workspace (`@collab/e2e`): builds web, starts `wrangler dev` for the API with local bindings, serves the SPA through it (relies on T007 for same-origin serving; until then document the temporary approach). Includes one smoke test (`/api/v1/health`) and an axe helper.
- `openapi:snapshot` script and the CI diff step. If the OpenAPI document does not exist yet, create the snapshot from T003's health route.
- Coverage thresholds for `apps/api/src/policy/**` (≥95%) and `apps/api/src/services/**` (≥80%) configured but not failing while those folders are empty.
- CI guard script that fails if the production web or API bundle contains `/__test`.
- `dependabot.yml` or Renovate config (weekly, grouped).

## Out of scope
Deploy workflow (T073). Writing feature tests.

## Files you own
`.github/**`, root Vitest/Playwright configs, `e2e/**`, `scripts/ci/*`.

## Acceptance criteria
- A PR with a deliberate type error, lint error, failing test, or OpenAPI drift fails CI.
- The smoke E2E test runs green in CI.
- Documented single-command local equivalents for each CI job in `README` (root) under "Development".

## Tests
CI itself. Plus a unit test for the `/__test` bundle guard script.
