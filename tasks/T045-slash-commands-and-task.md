# T045 — Slash command registry and /task

**Phase:** 4 · **Depends on:** T044 · **Requirements:** CHAT-05

## Read first
`AGENTS.md`, `docs/REALTIME_CHAT.md` §7, `docs/API_SPEC.md` §10 (commands), `docs/DECISIONS.md` O13.

## Goal
The extensible command framework and the first command, `/task`.

## Scope
Shared (`packages/shared/src/commands/`):
- `types.ts` (`CommandDefinition`, `CommandResult`, `ParseResult`), `registry.ts` (array of definitions), `task.ts` (definition with `parseArgs`).
- `/task` grammar: `<title> [<@user:ID>] [due:<YYYY-MM-DD|today|tomorrow|+Nd>] [p:<urgent|high|medium|low>]`. Deterministic parser with clear error messages. Due dates resolved in the invoker's timezone.

API:
- `services/commands/index.ts` handler map, `services/commands/task.ts` handler.
- `POST /channels/:id/commands/:name` and WS `command.run`: re-parse and re-validate server-side, check channel membership and `availableIn`, enforce the rate limit, return a `CommandResult`.
- `/task` behavior per spec: project channel (and side chat of a project task) → create a **public** project task via the tasks service (assignee from the mention token must be a project member); elsewhere → private personal task (assignee token rejected). Post a `system` message authored by the invoker with body `created <@task:ID>`.
- Unknown command, bad args, or unavailable command → ephemeral `command.result` with usage, nothing posted.
- Document, in code comments and in `docs/` (a short "How to add a command" section appended to `REALTIME_CHAT.md` §7), the three steps to add a command.

Web:
- Composer `/` palette (combobox) listing commands from the shared registry with usage and examples, inline argument hint, validation preview before sending, and ephemeral result rendering (visually distinct, "only you can see this").
- System message rendering ("Maria created task [chip]").

## Out of scope
`/poll` (T046), `/remind` (T047).

## Files you own
`packages/shared/src/commands/*`, `apps/api/src/services/commands/*`, `routes/commands.ts`, `apps/web/src/lib/features/chat/commands/*`.

## Acceptance criteria
- Adding a dummy command in a test requires only one shared file, one handler and one line in each registry.
- `/task` in a DM creates a private personal task and never exposes it to the other participant.
- A crafted client sending an invalid `availableIn` or forged args is rejected server-side.
- The palette is keyboard operable and announces results.

## Tests
Parser unit tests (valid and invalid inputs, relative dates, timezone boundaries). Integration tests for all channel kinds and permissions. Playwright: E2E-05 `/task` part.
