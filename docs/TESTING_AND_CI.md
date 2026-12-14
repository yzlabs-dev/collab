# Testing and CI/CD

## 1. Strategy

| Layer | Tooling | Scope |
|---|---|---|
| Unit | Vitest | Pure logic: policy functions, Zod schemas, mention parser, command parsers, `/remind` time parser, fractional index, progress math, notification recipient resolution |
| Integration (API) | Vitest with the Cloudflare Workers pool (`@cloudflare/vitest-pool-workers`) | Real Worker runtime against local D1 (migrations applied), R2, KV, Queues, Durable Objects. Fakes for email and push gateways |
| Realtime | Same pool, two or more WebSocket clients | Delivery, ordering, reconnect, eviction |
| Component | Vitest + Testing Library for Svelte | Non-trivial components (composer, kanban card, editor wrapper) |
| E2E | Playwright (Chromium; WebKit smoke) | Critical journeys against a locally built app served by `wrangler dev` |
| Accessibility | `@axe-core/playwright` plus manual checklist | Every top-level route in E2E, in both themes (`A11Y_THEME`) |
| Visual | Playwright screenshots (`pnpm ui:shots`) | Every key screen × mobile/desktop × dark/light, compared against `docs/UI_SCREENS.md` |
| Contract | OpenAPI snapshot and WS frame schema tests | Prevent accidental API drift |

Verify current package names and Workers testing setup in official docs before wiring it. Do not copy snippets from memory.

## 2. Rules

1. Every task ships with tests for its acceptance criteria.
2. Any code that returns user content must have **permission tests** (§4).
3. No test calls real Google, Resend or push services. Use fakes and the OAuth stub (§5).
4. Tests are deterministic: inject clocks and id generators. No `sleep`. Use explicit signals or fake timers.
5. Each test file is independent. DB state is reset per test file (fresh D1 with migrations applied).
6. Fixtures come from factories in `apps/api/test/factories/` (`makeUser`, `makeProject`, `makeTask`, …). No raw inserts in tests.
7. Coverage: `policy/` ≥ 95% line coverage and `services/` ≥ 80%. No blanket threshold elsewhere.

## 3. Commands (root `package.json` scripts)

```
pnpm lint            # eslint + prettier check + banned UI patterns (lint:ui)
pnpm lint:ui         # scripts/check-ui-rules.mjs only
pnpm typecheck       # tsc -b / svelte-check
pnpm test            # all unit + integration
pnpm test:api        # api only
pnpm test:web        # web only
pnpm e2e             # playwright (builds web, starts wrangler dev)
pnpm ui:shots        # screenshots into .ui-shots/ (not part of e2e/CI)
pnpm build           # shared → web → api bundle check
pnpm db:generate     # drizzle-kit generate
pnpm db:migrate:local
pnpm openapi:snapshot
```

## 4. Permission test matrix (mandatory)

Build a table-driven suite `apps/api/test/permissions/*.test.ts`. Actors:

| Actor | Description |
|---|---|
| `adminMember` | Admin who is a member of project A |
| `adminOutside` | Admin not in project A |
| `memberA` | Member of project A, author of fixtures |
| `memberA2` | Another member of project A |
| `memberB` | Member of project B only |
| `disabled` | Disabled user with an old session |
| `anon` | No session |

Resources: projects, milestones, tasks (public, private, personal), task comments, todos, notes (public, private, personal), folders (note and document trees), documents and files, channels (project, workspace, DM, side), messages, calendar events (public, private, personal), notifications, activity events, search results, mention resolution.

For each resource and each of `GET (read)`, `list`, `create`, `update`, `delete`, `publish`, assert exactly the outcome in the matrix in `AUTH_AND_PERMISSIONS.md` §7. Specific must-pass assertions:

1. `adminOutside` can read **public** items of project A, and gets `404` for memberA's **private** items.
2. `memberB` gets `404` (not `403`) for any project A resource, including search and mention resolution.
3. A private task's title never appears in: task lists, search, activity feeds, notifications, calendar overlays, mention resolution, side chats for other users.
4. After removing `memberA2` from project A: they get `404` for project A items, including items they authored privately; their channel memberships are gone; a live socket receives `channel.removed`; re-adding restores access to their own private items.
5. Todos of `memberA` are invisible to everyone else, including when attached to a public task.
6. DMs are readable only by their two participants. `adminOutside` gets `404`.
7. A file attached to a DM is readable by both participants and nobody else. A private document shared into a DM is readable by the DM participants through the attachment, and the original document remains `404` for them via the document endpoints.
8. `disabled` user's session returns `401`, sockets are closed with 4001.
9. Archived project: writes return `409 project_archived`, reads still work.
10. Last-admin guard on demote and disable.
11. `anon` gets `401` on every authenticated route (enumerate routes from the OpenAPI document, so a new route without auth fails CI).
12. Private notes and documents inside a shared project folder remain `404` for other members and admins; the folder itself is visible to project members and never to non-members. Personal folders are invisible to everyone but their creator.

Also add a **route enumeration test**: every route in the OpenAPI document is either on the public allowlist or returns `401` without a session.

## 5. Auth testing

- Provide a **local OAuth stub** (`apps/api/test/oauth-stub`) that serves discovery-like endpoints and a JWKS, and issues ID tokens with configurable `sub`, `email`, `email_verified`, `nonce`. The API reads `GOOGLE_OAUTH_BASE_URL` and `GOOGLE_JWKS_URL` **only** when `ENVIRONMENT` is `test` or `development`.
- Required cases: invite happy path; wrong Google email; unverified email; expired invite; revoked invite; reused invite; resend invalidates old link; state mismatch; nonce mismatch; expired signed cookie; disabled user sign-in; unknown Google account; bootstrap admin first login links identity; second login uses `sub`.
- Session cases: sliding expiry updates at most hourly; absolute cap; revoke one; revoke others; logout; role change takes effect on the next request.
- CSRF cases: missing `X-Requested-With`; cross-origin `Origin`; WS upgrade with bad `Origin`.

## 6. Notification and chat test cases

Realtime:

- Message round trip between two sockets; order preserved under 50 rapid sends from two clients.
- Idempotent retry with the same `clientMsgId` produces one message and one broadcast.
- D1 failure injection → no broadcast and an error ack.
- Edit, delete, reaction broadcasts. Deleted message body not returned by REST.
- Reconnect backfill with `after`. No duplicates, no gaps.
- Membership removal evicts the user and blocks further sends.
- Rate limit hit returns `rate_limited`.
- Typing indicators expire. Presence transitions active → idle → offline.
- Read pointer only moves forward. Unread and mention counts correct.
- Poll voting rules: single vs multi, closed poll, change vote.
- Mention validation matrix (`REALTIME_CHAT.md` §6) including private-item rejection in shared channels.
- Slash commands: `/task` in project channel, in DM, in side chat; `/poll` parsing errors; `/remind` forms and invalid inputs.

Notifications:

- Recipient resolution for every type: actor excluded, access re-check, preferences, project mute and its exceptions.
- Dedupe keys: re-processing the same activity event creates no duplicate.
- DM collapsing.
- Push decision: no push when an active client exists; push when idle; `410` disables the subscription; `5xx` retries.
- Escalation sweep: unread critical notification emailed after the delay as one digest; read or acknowledged ones are skipped; `email` preference off skips; reading a channel past a mention clears escalation.
- Reminder dispatch idempotency; calendar reminders re-arm when `starts_at` changes; cancelled events send no reminder.
- Invite email sent regardless of preferences and logged.

## 7. E2E journeys (Playwright)

| ID | Journey |
|---|---|
| E2E-01 | Bootstrap admin signs in, invites a member, member accepts via the stub OAuth and lands in the app |
| E2E-02 | Admin creates a project, adds the member, both see it, non-member does not |
| E2E-03 | Create milestone and tasks, drag a card across columns (mouse) and move one using the keyboard alternative, verify progress updates |
| E2E-04 | Private vs public: create a private task and note, verify the other member cannot see them anywhere (lists, search, chat mention search) |
| E2E-05 | Two browsers chat in a project channel: send, edit, react, `@mention`, typing indicator, read receipt, `/task`, `/poll` vote |
| E2E-06 | `/remind me in 1m …` with a controllable clock or dev endpoint, receives in-app notification and acknowledges |
| E2E-07 | Upload a document (and reject a >25 MB or blocked file), preview an image, share a document into a DM |
| E2E-08 | Create a calendar event with attendee and reminder, attendee sees it and gets a notification |
| E2E-09 | Notes folder tree: create, rename, move a note and a folder, delete an empty folder; editor autosave and conflict banner using two sessions |
| E2E-10 | Disable a member: their open session is signed out and the socket closes |
| E2E-11 | PWA: manifest valid, service worker registered, app shell loads offline with banner |

Axe checks run on every top-level route in both themes (`A11Y_THEME=dark|light` to run one) with zero serious or critical violations. Visual review uses `pnpm ui:shots`, which is deliberately excluded from `pnpm e2e` and CI; open the images for the screens you touched at 390×844 and 1440×900 in dark and light. `pnpm lint` also runs `lint:ui`, which fails on the banned patterns in `docs/UI_DESIGN_SYSTEM.md` §9 (hard-coded colours, bordered cards, hand-styled buttons, `!important`, `max-w-5xl` in the shell).

Time control for E2E: the Worker exposes **no** time-travel endpoints in production. In `test` and `development` builds only, a dev-only cron trigger route (`POST /api/v1/__test/cron` with `{ cron?, now? }`) and side-effect recorders are enabled. They are selected at **build time** by `define.__TEST_SUPPORT__` in `wrangler.jsonc` (false for the `production` environment), so esbuild removes the routes from the deployed bundle; `ENVIRONMENT === 'production'` is a second runtime guard. Never ship these in production builds. `pnpm check:bundle` builds the `production` environment and `scripts/ci/check-no-test-routes.mjs` fails if the marker survives.

Test-only endpoints (development/test builds):

| Endpoint | Purpose |
|---|---|
| `GET/DELETE /api/v1/__test/emails` | Recorded outbound email bodies (invite links) |
| `GET/DELETE /api/v1/__test/push` | Recorded push attempts made through the dev gateway |
| `POST /api/v1/__test/cron` | Run cron handlers now, optionally at a chosen `now` |
| `GET /api/v1/__test/oauth/jwks`, `/authorize`, `POST /token` | In-Worker Google OAuth double |

The OAuth double chooses the Google account from the `__test_oauth` cookie (base64url JSON `{sub,email,name}`), set by `e2e/support/api.ts`.

## 8. CI (GitHub Actions)

Files in `.github/workflows/`:

### `ci.yml` (on pull request and on push to `main`)

Jobs, with caching of the pnpm store:

1. `lint-typecheck`: install, `pnpm lint` (includes `lint:ui`), `pnpm typecheck`.
2. `test`: `pnpm test` (API integration + web unit) with coverage upload as an artifact.
3. `openapi`: regenerate OpenAPI and diff against `apps/api/openapi.snapshot.json`.
4. `build`: `pnpm build`, report web bundle sizes, `grep` guard for test-only routes in the production bundle.
5. `e2e`: install Playwright browsers, `pnpm e2e`. Upload traces on failure. Required on PRs. `pnpm ui:shots` is local-only and never runs here.

### `deploy.yml` (on push to `main` after `ci.yml` succeeds, plus manual dispatch)

Uses the GitHub environment `production` (optionally with required reviewers). Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. Steps:

1. Checkout, install, build `packages/shared` and `apps/web`.
2. Apply D1 migrations to production: `wrangler d1 migrations apply <DB_NAME> --remote`. Migrations are forward-only. A failed migration stops the deploy.
3. `wrangler deploy` for `apps/api` (includes static assets and Durable Object migrations).
4. Smoke test: `GET /api/v1/health`, then fetch `/` and check the manifest.
5. On failure, the job summary tells the operator how to roll back: redeploy the previous Worker version via the Cloudflare dashboard or `wrangler rollback`, and D1 Time Travel for data (verify availability and retention in current docs).

Worker secrets (`GOOGLE_CLIENT_SECRET`, `COOKIE_SIGNING_SECRET`, `RESEND_API_KEY`, `VAPID_PRIVATE_KEY`) are set once with `wrangler secret put`. They are not stored in GitHub. Non-secret vars live in `wrangler.jsonc`.

### Repository hygiene

- Trunk-based. Short-lived branches `task/T###-slug`. PRs require green CI.
- Conventional commit messages (`feat(api): …`, `fix(web): …`). Not enforced by tooling in the MVP.
- Dependabot or Renovate for dependency updates (weekly), grouped.
- `CODEOWNERS` optional.

## 9. Migration discipline

- Generated by `drizzle-kit`, plus hand-written SQL files for FTS, triggers, partial indexes and CHECKs.
- Never edit a merged migration. Never reorder.
- A migration PR must apply cleanly on an empty database **and** on a database at the previous migration. CI does both.
- Destructive changes (drop column or table) need two steps over two deploys.
- Multiple agents working in parallel: migration file names use a timestamp prefix. If two PRs collide, the later one renumbers and re-generates.

## 10. Release checklist (each deploy)

- [ ] CI green, E2E green
- [ ] Migrations reviewed. New columns nullable or with defaults
- [ ] No secrets in the diff
- [ ] `openapi.snapshot.json` updated if the API changed
- [ ] Manual smoke on production: sign in, send a message, create a task, receive a push (test button)
