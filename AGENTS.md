# AGENTS.md — Rules for every coding agent

This file is canonical for all agents and models (Claude Code, Cursor, Codex, others). `CLAUDE.md` points here.

## 1. Start here

1.  Read this file.
2.  Open your assigned task in `tasks/T###-*.md`. Read **only** the docs it lists under "Read first".
3.  Check that every task in "Depends on" is `done` in `tasks/STATUS.md`. If not, stop and report. Do not stub other tasks' work.
4.  Do the task. Stay inside its scope.
5.  Update `tasks/STATUS.md` (set your task to `done` with the PR link) in the same PR.

If something is ambiguous or contradicts a doc, **do not guess**. Leave a `// QUESTION(T###): …` comment where relevant, list it in the PR description, and pick the safest minimal behavior. Never silently change a decision in `docs/DECISIONS.md`.

## 2. Product in one paragraph

Single-tenant, invite-only collaboration platform for 3–10 freelancers. Roles: `admin` and `member` (global). Access to a project = assigned to it. Items are `private` (author only, even admins can't see) or `public` (everyone in the project). Hierarchy: Project → Milestone → Task → Todo (todos are owner-only). Notes, documents, real-time chat (channels, DMs, side chats, mentions, `/task` `/poll` `/remind`), internal calendar, notifications (PWA push; email only for critical). Hosted on Cloudflare at `https://collab.yzlabs.dev`: Hono Worker + Svelte static SPA on one domain. Notes and documents are organized in nested folders (D37).

## 3. Stack and layout

- pnpm monorepo: `apps/api` (Hono on Workers), `apps/web` (SvelteKit, `adapter-static`, SPA), `packages/shared` (Zod schemas, types, constants, WS protocol, command registry).
- Cloudflare bindings are named in `docs/ARCHITECTURE.md` §5. Use exactly those names.
- TypeScript strict everywhere. ESM only.
- Do not pin library versions from memory. Use the latest stable at implementation time, commit the lockfile, and check official docs for current APIs and Cloudflare limits.

## 4. Non-negotiable conventions

**Architecture**

- Routes parse input with Zod and call services. No SQL in routes.
- Services hold business logic. They call `policy/` for every access decision.
- `policy/` is the **only** place access rules live. Never write ad-hoc permission checks in routes, services, DOs or the frontend (the frontend may hide UI, but the API enforces).
- `packages/shared` is the single source of truth for schemas and types. Never duplicate a type or validation rule in an app.

**Data**

- IDs are ULIDs generated server-side. Timestamps are UTC integer milliseconds. Date-only fields are `YYYY-MM-DD`.
- Soft delete user content (`deleted_at`) and always filter it.
- Multi-statement writes use `db.batch([...])` (D1 has no interactive transactions via bindings).
- Never edit a merged migration. Add a new one. Migration file names have a timestamp prefix.
- Search and list queries must apply the canonical access predicates from `docs/DATA_MODEL.md` §9.

**Security**

- Inaccessible resources return `404`, not `403`.
- Never log tokens, cookies, session ids, OAuth codes, push endpoints or message bodies.
- Sessions are opaque and stored hashed. Never put the role in the session. Read it per request.
- Never render untrusted HTML. No `{@html}` without DOMPurify. User Markdown goes through the shared sanitizing renderer.
- Mutating endpoints require the CSRF headers per `docs/AUTH_AND_PERMISSIONS.md` §5.
- No test-only routes or env overrides in production paths (see `docs/TESTING_AND_CI.md` §7).

**Errors and logging**

- Use the shared error codes and shape from `docs/API_SPEC.md` §1. Throw typed `AppError`s in services. A single error handler maps them to responses.
- Structured logs with the request id.

**Cloudflare specifics**

- Workers have no filesystem and no long-lived memory. Don't keep state in module globals across requests. Use D1, KV, R2, DOs.
- Use Web APIs (`fetch`, WebCrypto, `Request`/`Response`). Avoid Node-only APIs. Enable `nodejs_compat` only if a dependency truly needs it and note why.
- Durable Objects: single-threaded per instance, guard against duplicate processing, use the WebSocket Hibernation API, keep D1 as the source of truth.
- Queue consumers and cron jobs must be idempotent.
- Respect platform limits. Verify them in current docs when your task touches size, count or duration.

**Frontend**

- Svelte 5 runes. No class-component style legacy syntax.
- Styling uses design tokens (`docs/FRONTEND_DESIGN.md` §3). No hard-coded colors.
- Every interactive feature is keyboard operable and labeled. Drag and drop always has a non-drag alternative. Don't rely on color alone.
- Forms validate with the shared Zod schemas.
- Don't cache API responses or downloads in the service worker.

## 5. Scope discipline

- Implement only what your task lists under "Scope". Anything under "Out of scope" belongs to another task.
- Don't add dependencies without a one-line justification in the PR and a bundle or size note for web packages.
- Don't refactor unrelated code. Don't rename shared exports without checking usages across the monorepo.
- Changes to `packages/shared` must be additive and small. Merge them early.
- Don't implement postponed features (see `docs/ROADMAP.md`).

## 6. Working in parallel with other agents

- Each task lists "Files you own". Avoid editing other tasks' files beyond tiny, additive wiring (e.g. registering a route in `app.ts`).
- Register routes, DOs, queue consumers and commands through the index files documented in your task. Keep those edits to a single line each to minimize conflicts.
- If a rebase conflict appears in a shared index file, keep both sides.
- Migrations: use the timestamp naming. If two PRs collide, the later one regenerates.

## 7. Commands

```
pnpm install
pnpm dev                 # api (wrangler dev) + web dev server proxying /api
pnpm lint
pnpm typecheck
pnpm test                # unit + integration
pnpm e2e
pnpm build
pnpm db:generate         # after editing the Drizzle schema
pnpm db:migrate:local
pnpm openapi:snapshot    # after changing the API surface
```

Run `pnpm lint && pnpm typecheck && pnpm test` before opening a PR. Run `pnpm e2e` when your task changes a user journey.

## 8. Definition of done (every task)

- [ ] All acceptance criteria in the task file are met
- [ ] Tests listed in the task are written and pass. Permission tests included if user content is touched
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` pass
- [ ] No TODOs left without a `QUESTION(T###)` or a task reference
- [ ] OpenAPI snapshot updated if the API changed
- [ ] Docs updated if behavior differs from the spec (explain why in the PR, and flag it for the owner)
- [ ] `tasks/STATUS.md` updated

## 9. PR description template

```
## Task
T### — <title>

## What changed
<short bullets>

## Requirements covered
<IDs from docs/PRD.md>

## How I verified
<commands run, tests added, manual checks>

## Spec deviations / assumptions touched
<none | list, with doc references>

## Open questions
<none | list of QUESTION(T###) items>
```

## 10. Git

- Branch: `task/T###-short-slug`.
- Commits: conventional style (`feat(api): …`). Keep commits focused.
- Add any attribution lines your harness requires. Otherwise none are needed.

## 11. When blocked

State what you tried, what the spec says, and the smallest decision needed from the owner. Do not work around a blocker by changing other tasks' code or the spec.

## 12. UI work (tasks U00–U11)

Applies to any change under `apps/web` that affects how something looks.

- Read `docs/UI_DESIGN_SYSTEM.md` and the relevant screen in `docs/UI_SCREENS.md` before changing UI. They override `docs/FRONTEND_DESIGN.md` where they conflict. Use tokens only, never raw colours.
- Check the banned patterns table (`UI_DESIGN_SYSTEM.md` §9): no bordered cards, no `opacity-0` toolbars that reserve space, no raw hand-styled buttons, no global `!important` size rules.
- Both themes are required. Dark is the default, Light must look just as intentional. Check each change in both.
- Screenshot loop: run `pnpm ui:shots` (task U00), open the images for the screens you touched at 390×844 and 1440×900 in both themes, compare with the wireframe, fix, repeat. Do not report a UI task done without having looked at the screenshots.
- Tracker: `tasks/UI_STATUS.md`. Order: U00, U01, U02, U03, then U04–U09 (U04→U05→U06 chat, U07→U08 notes, U09 rest), U10 optional, U11 last.
- One screen group per PR. Keep existing component props, tests and API usage unless the task says otherwise.

## Notes

- Use plan mode for tasks that touch more than one package, then implement.
- Prefer small, verifiable steps: write the Zod schema in `packages/shared` first, then the service and policy, then the route, then tests.
- Run `pnpm lint && pnpm typecheck && pnpm test` before declaring a task done.
- Do not modify files under `docs/` unless your task says so or the spec is wrong. If the spec is wrong, say so in the PR and flag it for the owner.
