# T001 — Monorepo scaffold

**Phase:** 0 · **Depends on:** none · **Requirements:** NFR

## Read first
`AGENTS.md`, `docs/ARCHITECTURE.md` §8–9, `docs/TESTING_AND_CI.md` §3.

## Goal
An empty but fully wired pnpm monorepo that installs, lints, type-checks and runs tests with zero features.

## Scope
- Root: `package.json`, `pnpm-workspace.yaml` (`apps/*`, `packages/*`), `tsconfig.base.json` (strict, ESM, `noUncheckedIndexedAccess`), `.gitignore` (incl. `.dev.vars`, `.wrangler`, build outputs), `.editorconfig`, `.nvmrc`/`engines`.
- ESLint (flat config) and Prettier shared at the root, with TypeScript and Svelte support.
- Create empty workspaces `apps/api`, `apps/web`, `packages/shared` each with a `package.json` and `tsconfig.json` extending the base. Names: `@collab/api`, `@collab/web`, `@collab/shared`.
- Root scripts exactly as listed in `docs/TESTING_AND_CI.md` §3. Scripts that have no target yet may echo "not configured" and exit 0.
- Copy this spec pack into `docs/`, `tasks/`, `AGENTS.md`, `CLAUDE.md`, `README.md` at the repo root if not already there.
- Commit `.dev.vars.example` placeholder at `apps/api/` (empty with comments).

## Out of scope
Any runtime code, Hono, SvelteKit, Wrangler config, CI (T006).

## Files you own
Root config files, workspace `package.json`/`tsconfig.json` files.

## Acceptance criteria
- `pnpm install` succeeds from a clean clone.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` all pass (even if trivially).
- Workspace packages resolve each other via `workspace:*`.
- No dependency versions are copied from this spec. Lockfile committed.

## Tests
A trivial Vitest test in `packages/shared` proving the test runner works.
