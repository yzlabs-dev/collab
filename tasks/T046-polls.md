# T046 — Polls

**Phase:** 4 · **Depends on:** T045 · **Requirements:** CHAT-05

## Read first
`AGENTS.md`, `docs/REALTIME_CHAT.md` §7 (`/poll`), `docs/DATA_MODEL.md` §5 (polls), `docs/API_SPEC.md` §10.

## Goal
`/poll` command with live voting.

## Scope
- Migration for `polls`, `poll_options`, `poll_votes`.
- Shared: `/poll` definition. Grammar: `"Question" "Option A" "Option B" [... up to 10] [--multi] [--closes <30m|2h|1d>]` (max 14 days). Quoted-string parser handling escaped quotes and clear errors for unbalanced quotes, fewer than 2 or more than 10 options.
- Handler creates a `kind = 'poll'` message (body = question) with the poll and options in one batch via `ChannelDO.postMessage`.
- `PollDto` embedded in `MessageDto` (options with counts, `myVotes`, voters list limited to channel members, `closed`).
- Routes `POST /polls/:id/votes` (replaces the user's votes; single-choice rejects >1 option), `DELETE /polls/:id/votes`, `POST /polls/:id/close` (poll creator or admin). Closed or expired polls reject votes with `409 poll_closed`.
- `closes_at` enforced on write and swept by the per-minute cron (`cron/polls.ts`) which closes expired polls and broadcasts `poll.updated`.
- WS `poll.vote` frame and `poll.updated` broadcasts.

Web:
- Poll card in the message list: options as a radio group (single) or checkbox group (multi), result bars with percent and counts **as text**, voters expandable, "Close poll" for creator/admin, closed state. Fully keyboard operable with live updates announced politely.

## Out of scope
Anonymous polls, editing a poll after creation.

## Files you own
`packages/shared/src/commands/poll.ts`, `apps/api/src/services/{polls,commands/poll}.ts`, `routes/polls.ts`, `cron/polls.ts`, `apps/web/src/lib/features/chat/polls/*`.

## Acceptance criteria
- Single-choice polls never hold two votes from one user even under concurrent requests.
- Non-members of the channel cannot see or vote (`404`).
- Auto-close happens within a minute of `closes_at`. Votes after close fail.
- Counts shown to all viewers are consistent after reconnect.

## Tests
Parser unit tests, integration tests for voting rules and concurrency, cron test with injected clock, component tests for the card.
