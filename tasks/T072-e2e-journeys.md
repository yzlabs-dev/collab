# T072 — E2E journeys

**Phase:** 6 · **Depends on:** T071 · **Requirements:** NFR-07, all journeys in PRD §7

## Read first
`AGENTS.md`, `docs/TESTING_AND_CI.md` §4–7, `docs/PRD.md` §7.

## Goal
A complete, reliable Playwright suite for the critical journeys, and the permission suite verified end to end.

## Scope
- Implement or finish E2E-01 … E2E-11 from `TESTING_AND_CI.md` §7 using the OAuth stub (T014), the fake email and push gateways (expose their recorded outputs through dev/test-only endpoints enabled solely when `ENVIRONMENT` is `test`), and a controllable clock for reminders (`X-Test-Now` or a test-only cron trigger, test builds only).
- Multi-user scenarios use multiple browser contexts.
- Page-object helpers in `e2e/support/` (sign in as user X, create project, etc.) that go through the API for setup where possible to keep tests fast.
- Re-run the full permission matrix (`TESTING_AND_CI.md` §4) at the API level and confirm it covers every route (route enumeration test passes).
- Flake control: retries limited to 1, traces on first retry, no arbitrary sleeps. Quarantine policy: a flaky test is fixed or deleted within the task, not skipped.
- CI runtime budget: the whole E2E job under 15 minutes (shard if necessary).
- Verify the production bundle contains no test-only routes (CI guard from T006).

## Out of scope
New product behavior.

## Files you own
`e2e/**`, test-only endpoints gated by `ENVIRONMENT`.

## Acceptance criteria
- All E2E journeys pass three consecutive CI runs.
- The route enumeration test fails if a new authenticated route is left unprotected (verify by temporarily adding one).
- Production builds expose no `/__test` paths (verified by the guard and a smoke check against a production-config build).

## Tests
The suite itself.
