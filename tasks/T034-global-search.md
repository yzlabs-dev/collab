# T034 — Global search

**Phase:** 3 · **Depends on:** T022, T030, T032 · **Requirements:** SRCH-01

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §8–9, `docs/API_SPEC.md` §13, `docs/FRONTEND_DESIGN.md` §6.12.

## Goal
One search endpoint and UI across projects, tasks, notes, documents and (later) messages, with strict permission filtering.

## Scope
API:
- `GET /search` per `API_SPEC.md` §13. Query sanitization for FTS5 (escape or tokenize user input; never pass raw operators; prefix matching for the last token).
- For each type: FTS match → join base table → apply `scopedReadSql` (or channel membership for messages) → `LIMIT`. Projects are matched by name via `LIKE` on accessible projects.
- Snippets with highlighted matches (use FTS5 `snippet()`; output HTML-escaped with a safe highlight marker that the client turns into `<mark>`).
- A messages branch that returns empty until T042 creates `messages_fts`. Structure the code so enabling it is a one-line change in T042.
- Rate limited with the `default` preset.

Web:
- Top-bar search with `/` shortcut focusing it, a results page `/search?q=` with grouped results, type filter, project filter, keyboard navigation, and links to each item.
- Debounced instant results dropdown (top 5) in the top bar.

## Out of scope
Search inside chat UI (T043 links into this).

## Files you own
`apps/api/src/services/search.ts`, `routes/search.ts`, `apps/web/src/routes/(app)/search/**`, `lib/features/search/*`.

## Acceptance criteria
- Private items never appear for anyone but the author (including admins).
- Items from projects the user isn't in never appear, even if the text matches exactly.
- Special characters (`"`, `*`, `:`, `-`, `NEAR`) in queries never cause errors or operator injection.
- Highlights can't inject HTML.

## Tests
Integration tests across all actors in the permission matrix. Property-style test feeding random punctuation into `q`. Component and Playwright tests for keyboard navigation (part of E2E-04).
