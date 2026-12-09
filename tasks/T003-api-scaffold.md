# T003 — API scaffold

**Phase:** 0 · **Depends on:** T001, T002 · **Requirements:** NFR-04, NFR-06

## Read first
`AGENTS.md`, `docs/ARCHITECTURE.md` §1–6, §8–10, `docs/API_SPEC.md` §1, §2, §16.

## Goal
A running Hono Worker with the middleware backbone, typed bindings, OpenAPI plumbing and a health endpoint.

## Scope
`apps/api/`:
- `wrangler.jsonc` with name placeholders, compatibility date (current), bindings **declared** per `ARCHITECTURE.md` §5 (`DB`, `FILES`, `KV`, `CHANNEL_DO`, `USER_DO`, `Q_EVENTS`, `Q_PUSH`, `Q_EMAIL`). Where a binding's resource doesn't exist yet, document local-dev behavior in comments.
- `src/index.ts` exporting `{ fetch, queue, scheduled }` (queue and scheduled dispatch to empty registries that later tasks extend) and re-exporting DO classes (added later).
- `src/app.ts`: Hono app on `/api/v1`, using the OpenAPI-capable Hono setup from `API_SPEC.md` §16, exports `AppType`.
- `src/env.ts`: `Env` type for all bindings and vars from `ARCHITECTURE.md` §5, plus a validated `getConfig(env)` using Zod (fail fast with a clear error).
- Middleware: request id (also returned as `X-Request-Id`), structured logger, error handler mapping `AppError` and Zod errors to the standard error shape (500s hide internals), 404 JSON handler for `/api/*`, body-size guard.
- `GET /api/v1/health` (public): returns `{ ok: true, time }`. Includes a lightweight `SELECT 1` check when `DB` is available.
- `.dev.vars.example` listing every secret and var.
- A service-and-route layout skeleton per `ARCHITECTURE.md` §8 (empty folders with `.gitkeep` or index files): `routes/`, `services/`, `policy/`, `db/`, `do/`, `queues/`, `cron/`, `lib/`, `middleware/`.
- A registry pattern for route modules (`routes/index.ts` exports an array of route registrars) so later tasks add one line.

## Out of scope
Auth, DB schema (T005), real bindings provisioning (T073), static assets (T007).

## Files you own
`apps/api/src/{index,app,env}.ts`, `apps/api/src/middleware/*`, `apps/api/src/routes/index.ts`, `apps/api/src/routes/health.ts`, `apps/api/wrangler.jsonc`.

## Acceptance criteria
- `pnpm --filter @collab/api dev` starts and `/api/v1/health` responds.
- Unknown `/api/*` paths return JSON 404 in the standard shape.
- A thrown `AppError('forbidden')` returns 403 with the standard shape and request id. A thrown unknown error returns 500 with no stack or message leak.
- Logs are JSON, include the request id, and never include headers like `cookie` or `authorization`.
- `AppType` is exported and importable from the web app as a type.

## Tests
Integration tests with the Workers test pool: health, 404 shape, error mapping, request id propagation.
