# T067 — Activity feed

**Phase:** 5 · **Depends on:** T019, T025 · **Requirements:** NTF-05

## Read first
`AGENTS.md`, `docs/NOTIFICATIONS_AND_EVENTS.md` §3, §9, `docs/API_SPEC.md` §14, `docs/FRONTEND_DESIGN.md` §6.2.

## Goal
Read APIs and UI for the activity feed.

## Scope
API:
- `GET /projects/:id/activity` (project audience events, newest first, cursor) with project access required.
- `GET /activity` personal feed: project events for accessible projects, the actor's `user`-audience events, and `admins`-audience events for admins.
- Title resolution at read time through the policy: when the entity is no longer readable by the viewer, return a generic line without the title. Soft-deleted entities show "deleted item".
- Response shape: `ActivityItemDto { id, type, actor, entity: { type, id, title? , url? }, createdAt, summary }` where `summary` is built from a shared renderer so web and tests agree.
- Retention cron: delete events older than 365 days.

Web:
- Project Activity tab and overview widget; Home "recent activity" slot; `/me` section for personal feed. Each item: icon + text, actor avatar, relative time (with absolute time on hover/focus), link. "Load more".
- Group consecutive events on the same entity by the same actor within 10 minutes ("Maria updated 'Roadmap' 4 times") on the client.

## Out of scope
Filtering by type (post-MVP), real-time push of feed items.

## Files you own
`apps/api/src/services/activityFeed.ts`, `routes/activity.ts`, `cron/activity-retention.ts`, shared summary renderer, `apps/web/src/lib/features/activity/*`, project activity route.

## Acceptance criteria
- A user never sees feed items for projects they can't access, nor `admins` events unless admin.
- Private item activity never leaks to others (title or existence).
- A removed member stops seeing that project's feed immediately.
- Pagination is stable while new events arrive.

## Tests
Integration tests across actors (permission suite entries), unit tests for summaries and grouping.
