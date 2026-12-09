# T040 — Channels and membership API

**Phase:** 4 · **Depends on:** T020 · **Requirements:** CHAT-01, CHAT-07 (data side), CHAT-08

## Read first
`AGENTS.md`, `docs/DATA_MODEL.md` §5, `docs/REALTIME_CHAT.md` §1, §8, `docs/API_SPEC.md` §10, `docs/AUTH_AND_PERMISSIONS.md` §6–7.

## Goal
Channel management and membership rules for all four kinds, without messaging.

## Scope
- Complete the channel schema per `DATA_MODEL.md` §5: migration extending what T011 and T020 created (CHECK constraints, partial unique indexes on names, `dm_key`, side-chat parent fields, `last_message_id`, `archived_at`). Do not recreate existing tables.
- Shared schemas: `CreateChannelInput`, `ChannelDto` (members, unread fields default to 0 until T042/T049), `CreateSideChatInput`.
- `services/channels.ts`:
  - create workspace channel (any member), create project channel (any project member), name uniqueness (case-insensitive) → `409 name_taken`;
  - join and leave workspace channels (`#general` can't be left or deleted);
  - get-or-create DM with `dm_key` = sorted user ids, both members inserted atomically, cannot DM yourself or a disabled user;
  - create side chat from a task, milestone or document the actor can read; membership mirrors the parent audience (project members, or only the creator for personal parents); archive on parent soft-delete (hook called by the parent services — add a single-line call from `tasks`, `milestones`, `documents` delete paths);
  - rename, topic, archive, unarchive, delete (creator or admin, not DMs, not `#general`);
  - `syncProjectMembership(projectId)` reconciliation used by the daily cron;
  - `listChannelsForUser(actor)`.
- `cron/reconcile-channels.ts` daily: detect and repair drift between `project_members` and `channel_members`, logging counts.
- Routes per `API_SPEC.md` §10 (channel management portion). Message routes are T042.
- Emit `channel.created` activity for project channels.
- Hooks: after membership changes call `notifyMembershipChanged(channelId)` — an interface with a no-op default that T041 implements.

## Out of scope
Messages, Durable Objects, UI.

## Files you own
`apps/api/src/services/channels.ts`, `routes/channels.ts`, `cron/reconcile-channels.ts`, schema extension migration.

## Acceptance criteria
- Non-members get `404` on channels. Admins get no special access to DMs or non-project channels they're not in.
- DM get-or-create is idempotent and race-safe (two simultaneous calls → one channel).
- Removing a project member removes them from project channels and project-parented side chats.
- The reconcile cron repairs a manually corrupted state in tests.

## Tests
Integration tests per rule, permission suite entries for channels, DM race test.
