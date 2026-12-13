# collab — Specification Pack (MVP)

> Product name: `collab`. Production host: `https://collab.yzlabs.dev` on Cloudflare (`docs/DECISIONS.md` D35, D36).

A single-tenant collaboration platform for a small freelance team (3–10 people), hosted entirely on Cloudflare.

- **Backend:** Hono on Cloudflare Workers, D1, R2, KV, Queues, Durable Objects, Cron Triggers
- **Frontend:** Svelte 5 + SvelteKit (`adapter-static`, SPA mode), installable PWA
- **Shared:** Zod schemas and types in a pnpm monorepo

## How to use this pack

If you are a **coding agent**, read `AGENTS.md` first, then the task file you were assigned in `tasks/`. Each task file lists exactly which docs to read. Do not read everything unless the task says so.

If you are the **project owner**, read in this order:

1. `docs/DECISIONS.md` — what is confirmed, and what is still an assumption for you to confirm
2. `docs/PRD.md` — what we are building, with requirement IDs
3. `docs/ARCHITECTURE.md` — how it fits together on Cloudflare
4. `docs/ROADMAP.md` — phases and task order

## Development

Local equivalents of every CI job (see `.github/workflows/ci.yml`):

| CI job | Local command |
|---|---|
| Lint and typecheck | `pnpm lint && pnpm typecheck` |
| Tests | `pnpm test` |
| Bundle-guard unit test | `pnpm test:scripts` |
| Coverage (API policy ≥95%, services ≥80%) | `pnpm test:coverage` |
| OpenAPI snapshot | `pnpm openapi:snapshot` (then commit `apps/api/openapi.snapshot.json`) |
| Build and bundle guard | `pnpm build && pnpm check:bundle` |
| E2E smoke | `pnpm e2e` (first run: `pnpm --filter @collab/e2e exec playwright install --with-deps chromium`) |

Run everything locally:

```bash
pnpm setup:local   # install dependencies + apply migrations to the local D1
pnpm local         # migrate (idempotent) + build + start Worker and Vite
```

Open `http://localhost:8787`. Local values live in `apps/api/wrangler.jsonc` under the top-level `vars` block — no `.dev.vars` is required: the bootstrap admin is `admin@example.com`, rate limits are bypassed, and sign-in goes through the in-Worker Google stub, so no Google credentials are needed. Vite also runs on 5173 with an `/api` proxy for fast HMR; use 8787 when you want the real single-Worker routing.

Reset local data (users, sessions, uploads, Durable Object state):

```bash
rm -rf apps/api/.wrangler/state && pnpm db:migrate:local
```

`pnpm dev` is the underlying command; `pnpm e2e` uses it too, so Playwright exercises the same-origin Worker setup. `apps/api/.dev.vars` (git-ignored) applies when you want to override a local value, e.g. a real address for `BOOTSTRAP_ADMIN_EMAIL`.

First admin: the first request that needs auth seeds `BOOTSTRAP_ADMIN_EMAIL` and the workspace `#general` if the database still has no users. `pnpm bootstrap:local` does the same ahead of time.

Security headers on API responses come from Worker middleware; static asset responses are served before the Worker (`run_worker_first` is limited to `/api/*`) and get headers from a generated `apps/web/build/_headers`. The build hashes the inline theme and SvelteKit bootstrap scripts, so `script-src` needs no `'unsafe-inline'`; set `APP_ORIGIN` before the web build to point `connect-src` at a non-production host. Rate limits use fixed-window KV counters because the Workers rate-limiting binding only supports 10/60-second periods while admin invites and uploads need hour buckets; counts are approximate under bursts and documented in `apps/api/src/middleware/rateLimit.ts`.

## Contents

| File | Purpose |
|---|---|
| `AGENTS.md` | Rules and conventions for every coding agent (canonical) |
| `CLAUDE.md` | Pointer to `AGENTS.md` for Claude Code |
| `docs/DECISIONS.md` | Confirmed decisions, defaults applied, open assumptions |
| `docs/PRD.md` | Product requirements, scope, non-goals, requirement IDs |
| `docs/ARCHITECTURE.md` | Topology, bindings, repo layout, cross-cutting conventions |
| `docs/DATA_MODEL.md` | D1 schema, constraints, indexes, FTS |
| `docs/AUTH_AND_PERMISSIONS.md` | Invite flow, Google OAuth, sessions, access rules, permission matrix |
| `docs/API_SPEC.md` | REST endpoints, error format, pagination, conventions |
| `docs/REALTIME_CHAT.md` | Durable Objects, WebSocket protocol, mentions, slash commands, polls |
| `docs/NOTIFICATIONS_AND_EVENTS.md` | Activity events, notifications, web push, critical email |
| `docs/FRONTEND_DESIGN.md` | Routes, layout, components, state, PWA, accessibility |
| `docs/TESTING_AND_CI.md` | Test strategy, CI, deploy pipeline |
| `docs/ROADMAP.md` | Phases, dependency graph, task index |
| `tasks/T###-*.md` | Small self-contained tasks for agents |

Files created later by tasks (not in this pack yet): `docs/RUNBOOK.md` and `docs/GO_LIVE_CHECKLIST.md` (T073), `docs/a11y-report.md` (T071). `tasks/STATUS.md` is the live progress tracker.

## Ground rules for this pack

- Requirement IDs (e.g. `AUTH-04`) in `docs/PRD.md` are referenced by tasks and tests.
- Anything marked **ASSUMPTION** is not confirmed by the owner. Implement it as written, but keep it easy to change, and do not build features on top of it without asking.
- Library versions are intentionally not pinned here. Use the latest stable versions at implementation time, pin them in the lockfile, and verify current Cloudflare limits and APIs in the official docs before relying on any number quoted in this pack.
