# Architecture

## 1. Overview

One Cloudflare Worker serves everything on a single domain:

- `/api/*` → Hono application (REST + WebSocket upgrade)
- everything else → static SvelteKit SPA build via Workers Static Assets, with SPA fallback to `index.html`

Same domain means same-origin cookies, no CORS in production, and simple CSRF protection.

```mermaid
flowchart LR
  B[Browser: Svelte PWA] -- HTTPS --> W
  B <-- WSS /api/ws --> W
  subgraph CF[Cloudflare]
    W[Worker: Hono API + Static Assets]
    W --> D1[(D1: source of truth)]
    W --> R2[(R2: files)]
    W --> KV[(KV: rate limits, short TTL data)]
    W --> UDO[UserDO per user]
    W --> CDO[ChannelDO per channel]
    CDO -- fan-out --> UDO
    W --> QE[[Queue: events]]
    QE --> C1[Consumer: notifications]
    C1 --> UDO
    C1 --> QP[[Queue: push]]
    C1 --> QM[[Queue: email]]
    QP --> PS[Web Push senders]
    QM --> EM[Email provider]
    CR[Cron Triggers] --> W
  end
  PS --> B
  EM --> Inbox[(User inbox)]
```

## 2. Components

| Component | Responsibility |
|---|---|
| Worker (Hono) | HTTP API, WebSocket upgrade, auth, validation, policy checks, static asset serving |
| D1 | Source of truth for all relational data, messages and FTS indexes |
| R2 | File storage (documents, chat attachments). Private bucket, no public URLs |
| KV | Rate-limit counters and other short-lived data. Never a source of truth |
| `UserDO` | One per user. Holds that user's live WebSockets, presence state, and delivers realtime events and notifications. Decides push vs live delivery |
| `ChannelDO` | One per channel. Single writer for that channel: orders messages, persists to D1, fans out to members' `UserDO`s, relays typing events |
| Queue `events` | Receives activity events. Consumer turns them into notifications |
| Queue `push` | Web Push send jobs (retry and backoff per subscription) |
| Queue `email` | Email send jobs (invites, critical digests) with retry. Escalation due-times are found by the per-minute cron sweep, not by queue delays |
| Cron Triggers | Reminders, calendar reminders, cleanup, reconciliation |

## 3. Why these choices

- **D1 as the source of truth for messages:** global search, permission-filtered queries, and unread counts are plain SQL. At 3–10 users, volume is far below D1 limits.
- **One WebSocket per device (to `UserDO`), not one per channel:** the client holds one connection no matter how many channels exist. `ChannelDO` pushes to members. No subscription management.
- **`ChannelDO` as the single writer:** gives total ordering and idempotent writes per channel with no distributed locking.
- **Queues between events and delivery:** keeps request latency low and gives retries for push and email.
- **Same domain:** simplest cookie and CSRF model.

## 4. Message write path

1. Client sends `message.send` over WebSocket (or `POST /api/v1/channels/:id/messages` as a fallback). Both reach the same `ChannelDO.postMessage()`.
2. `ChannelDO` validates membership, input and idempotency key (`client_msg_id`), generates a monotonic ULID, and writes `messages` (+ mentions, attachments) to D1 in one batch.
3. If the D1 write fails, the client gets an error and nothing is broadcast.
4. `ChannelDO` fans out `message.created` to each member's `UserDO`, which forwards to their live sockets.
5. `ChannelDO` emits an activity event to Queue `events` (mentions, DMs) for notifications.

See `REALTIME_CHAT.md` for the protocol, membership caching and failure handling.

## 5. Bindings (names are fixed; agents must use exactly these)

| Binding | Type | Purpose |
|---|---|---|
| `DB` | D1 | Main database |
| `FILES` | R2 bucket | Documents and attachments |
| `KV` | KV namespace | Rate limits |
| `ASSETS` | Static Assets | SPA build |
| `CHANNEL_DO` | Durable Object namespace → `ChannelDO` | Per-channel coordination |
| `USER_DO` | Durable Object namespace → `UserDO` | Per-user sockets and delivery |
| `Q_EVENTS` | Queue producer + consumer | Activity events |
| `Q_PUSH` | Queue producer + consumer | Web Push jobs |
| `Q_EMAIL` | Queue producer + consumer | Email jobs |

### Environment variables and secrets

| Name | Kind | Description |
|---|---|---|
| `APP_ORIGIN` | var | Public origin, `https://collab.yzlabs.dev` in production |
| `APP_NAME` | var | Display name, `collab` |
| `BOOTSTRAP_ADMIN_EMAIL` | var | First admin email |
| `GOOGLE_CLIENT_ID` | var | OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | secret | OAuth client secret |
| `COOKIE_SIGNING_SECRET` | secret | HMAC key for short-lived signed cookies (OAuth state) |
| `RESEND_API_KEY` | secret | Email provider key (ASSUMPTION O11) |
| `EMAIL_FROM` | var | `notifications@<domain>` |
| `EMAIL_REPLY_TO` | var | Admin's real address |
| `VAPID_PUBLIC_KEY` | var | Web Push public key |
| `VAPID_PRIVATE_KEY` | secret | Web Push private key |
| `VAPID_SUBJECT` | var | `mailto:` contact for push services |
| `ESCALATION_DELAY_MINUTES` | var | Default `10` |

Local development uses `.dev.vars` (git-ignored). `.dev.vars.example` is committed.

## 6. Routing

- Wrangler assets config: directory is the SvelteKit build output, SPA fallback enabled, and the Worker runs first for `/api/*` (verify the exact option names in current Wrangler docs).
- All API routes live under `/api/v1/*`. The WebSocket endpoint is `GET /api/v1/ws`.
- Unknown `/api/*` paths return JSON 404, never the SPA shell.
- Static responses carry security headers (see `AUTH_AND_PERMISSIONS.md` §10).

## 7. Cron schedule

| Schedule | Job |
|---|---|
| every minute | Dispatch due user reminders and due calendar-event reminders |
| hourly | Delete expired invites and sessions older than retention, purge orphaned R2 objects, prune stale push subscriptions |
| daily | Reconcile `channel_members` against project and channel rules, report drift |

Every job is idempotent. A dispatch table with a unique key prevents double sends if a job runs twice.

## 8. Repository layout

```
/
├─ AGENTS.md  CLAUDE.md  README.md
├─ docs/                       # this spec pack
├─ tasks/                      # agent task files
├─ package.json  pnpm-workspace.yaml  tsconfig.base.json
├─ .github/workflows/          # CI and deploy
├─ apps/
│  ├─ api/                     # Hono Worker
│  │  ├─ wrangler.jsonc
│  │  ├─ drizzle/              # generated SQL migrations
│  │  ├─ src/
│  │  │  ├─ index.ts           # Worker entry: fetch, queue, scheduled
│  │  │  ├─ app.ts             # Hono app assembly
│  │  │  ├─ routes/            # one file per resource
│  │  │  ├─ services/          # business logic, no HTTP types
│  │  │  ├─ policy/            # permission functions (only place for access rules)
│  │  │  ├─ db/                # drizzle schema + client
│  │  │  ├─ do/                # ChannelDO, UserDO
│  │  │  ├─ queues/            # queue consumers
│  │  │  ├─ cron/              # scheduled jobs
│  │  │  ├─ lib/               # ids, crypto, email, push, errors
│  │  │  └─ middleware/
│  │  └─ test/
│  └─ web/                     # SvelteKit static SPA
│     ├─ svelte.config.js
│     ├─ static/               # manifest, icons
│     └─ src/
│        ├─ routes/
│        ├─ lib/{api,ws,stores,components,features,styles}
│        └─ service-worker.ts
└─ packages/
   └─ shared/                  # Zod schemas, types, constants, command registry, WS protocol
      └─ src/{schemas,ws,commands,permissions-types,ids,constants}
```

Layer rules:

- `routes/` parse input (Zod), call `services/`, shape output. No SQL in routes.
- `services/` hold business logic and call `policy/` for authorization. No HTTP objects.
- `policy/` is the **only** place where access rules are written. Every service that reads or writes user content calls it.
- `packages/shared` has no runtime dependencies besides Zod.

## 9. Cross-cutting conventions

| Topic | Convention |
|---|---|
| IDs | ULID strings (26 chars, sortable). Generated in the Worker or DO, never by the client, except `client_msg_id` |
| Time | Integer Unix milliseconds in UTC. Column names end in `_at`. Date-only values (due dates) are `YYYY-MM-DD` strings in `_date` columns |
| Errors | `{ "error": { "code": "...", "message": "...", "details"?: ... } }`. Codes are enumerated in `packages/shared` |
| Pagination | Cursor-based using ULIDs. See `API_SPEC.md` |
| Soft delete | `deleted_at` on user-authored content. Queries must filter it. Policy helpers include it |
| Concurrency | `version` integer on notes and tasks for optimistic concurrency |
| Validation | Zod schemas in `packages/shared`, reused by API, WS protocol and web forms |
| API typing | Hono RPC client type exported from the API and consumed by the web app. OpenAPI generated from the same Zod schemas |
| Logging | Structured JSON, request ID, user ID if known. Never log tokens, cookies or message bodies |
| Config | No config in code. Bindings and vars only |

## 10. Observability

- Workers Logs enabled. A `/api/v1/health` endpoint reports D1 and binding reachability (no secrets).
- Log every queue job outcome with attempt count. Dead-letter behavior for push and email is documented in `NOTIFICATIONS_AND_EVENTS.md`.
- No third-party error tracker in the MVP. Add one later behind a thin `reportError()` helper that already exists in `lib/`.

## 11. Security posture (summary)

- Opaque server-side sessions, HttpOnly Secure SameSite=Lax cookies.
- Mutating requests require a matching `Origin` and a custom header (`X-Requested-With: collab`). WebSocket upgrade checks `Origin`.
- All content access flows through `policy/`. R2 has no public access. Files are proxied through the Worker with permission checks.
- Rate limits on auth, invite, upload and message endpoints.
- Details in `AUTH_AND_PERMISSIONS.md`.

## 12. Environments

- **local:** `wrangler dev` with local D1, R2, KV, DO and Queues simulation. Web dev server runs separately in development only and proxies `/api` to the Worker.
- **production:** one Worker at `collab.yzlabs.dev`, one D1 database, one R2 bucket, one KV namespace, three queues.
- A staging environment is optional and post-MVP.

## 13. Limits to verify before building

Cloudflare limits change. Before relying on any of these, check current docs and record the finding in the PR:

- Request body size for the 25 MB upload path (streaming to R2 through the Worker)
- D1 database size, query and batch limits
- Durable Object WebSocket and memory limits, hibernation behavior
- Queue message size, batch size and delay limits
- Cron minimum granularity
- Static Assets file count and size limits
