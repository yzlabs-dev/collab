# Real-time Chat

Covers CHAT-01…CHAT-08. Read `ARCHITECTURE.md` §2–4 and `DATA_MODEL.md` §5 first.

## 1. Model

| Kind | Who is in it | Created by |
|---|---|---|
| `project` | Project members. Auto-created `#general` per project; extra channels by any project member | System / project member |
| `workspace` | Anyone who joined. `#general` is auto-joined by everyone | Any member |
| `dm` | Exactly two users | Either user (get-or-create) |
| `side` | Mirrors the parent task, milestone or document audience | Anyone who can read the parent |

No threads. Replies are plain messages. Group DMs are out of scope (ASSUMPTION O9).

## 2. Durable Objects

### `UserDO` (one per user, id = `idFromName(userId)`)

- Accepts the WebSocket for each of the user's devices. Use the **WebSocket Hibernation API**. Per-socket metadata (connection id, session id, device label, `state: active|idle`, `lastActiveAt`) is stored in the socket attachment so it survives hibernation.
- Receives events from `ChannelDO`s, the notification consumer and services, then forwards them to the user's live sockets.
- Tracks presence: `active` if any socket reported activity in the last 60 s, `idle` if sockets exist but none active, `offline` if no sockets. On change, tells the other online users' `UserDO`s (at 3–10 users, direct fan-out is fine; see §9 for scaling).
- Answers `hasActiveClient()` for the notification pipeline.
- `disconnectAll()` and `disconnectSession(sessionId)` close sockets after disable or session revoke, sending `session.revoked` first.
- Not directly reachable from the internet. Only the Worker calls it.

### `ChannelDO` (one per channel, id = `idFromName(channelId)`)

- Single writer for that channel.
- Methods (called via RPC from the Worker or from `UserDO`):
  - `postMessage(actorId, input)` → persists, fans out, returns the message
  - `editMessage`, `deleteMessage`, `setReaction`
  - `markRead(actorId, messageId)`
  - `typing(actorId, state)`
  - `invalidateMembers()` and `evict(userId)`
  - `castVote`, `closePoll`
- Caches the member list (loaded from `channel_members`) in memory with a short TTL (60 s) and explicit invalidation after membership changes. A check always falls back to D1 when the cache is cold.
- Uses a monotonic ULID generator so message ids sort in write order within the channel.
- Keeps no durable state other than the monotonic clock seed. D1 is the source of truth, so losing a DO never loses messages.

## 3. Write path details

```
client ──message.send──► Worker/UserDO ──RPC──► ChannelDO.postMessage
   ChannelDO: 1) check member, rate limit, input   2) parse mention tokens, validate (§6)
              3) INSERT message (+ mentions, attachments, FTS via trigger) in one db.batch()
              4) update channels.last_message_id
              5) fan out message.created to each member's UserDO
              6) emit activity events (mentions, dm) to Q_EVENTS
   ◄── ack {id, ok, message} ───────────────────────────────────────────
```

Rules:

- Nothing is broadcast unless the D1 batch succeeded.
- Duplicate `(channel, author, clientMsgId)` returns the stored message and does **not** broadcast again.
- Body limit 4000 characters (after trimming). Empty body is allowed only with attachments. Max 10 attachments.
- Rate limit: 10 messages per 10 s per user (in-memory token bucket in `UserDO`, backed by the REST limiter).
- Edits only by the author, deletes by the author or (non-DM) admin. Deleted messages are soft-deleted: the body is cleared in API responses (`deleted: true`), the FTS row is removed, attachments become unreadable via rule 2 in Auth §8.
- Edit re-parses mentions. Newly added user mentions trigger notifications. Removed mentions do not retract existing ones.

## 4. WebSocket protocol

Transport: `wss://collab.yzlabs.dev/api/v1/ws` in production (the dev origin in local development). Text frames, JSON. Each frame is `{ "t": "<type>", ... }`. Client requests carry `"id": "<client-generated>"` and receive `{ "t": "ack", "id", "ok": true, "data"? }` or `{ "t": "ack", "id", "ok": false, "error": { code, message } }`.

All frame schemas are Zod discriminated unions on `t` in `packages/shared/src/ws/`. Both sides validate every inbound frame. Unknown types are ignored by the client and rejected by the server. Frame size limit 64 KB.

### Client → server

| `t` | Fields | Notes |
|---|---|---|
| `ping` | | Every 25 s. Server replies `pong` |
| `presence.set` | `state: 'active'\|'idle'` | Sent on focus, blur, 60 s inactivity |
| `message.send` | `id, channelId, clientMsgId, body, attachmentFileIds?, shareDocumentIds?` | |
| `message.edit` | `id, messageId, body` | |
| `message.delete` | `id, messageId` | |
| `reaction.set` | `id, messageId, emoji, on: boolean` | |
| `typing` | `channelId, state: 'start'\|'stop'` | No ack. Client throttles to one `start` per 3 s |
| `read` | `channelId, messageId` | Monotonic |
| `command.run` | `id, channelId, name, rawArgs, clientMsgId` | Same as the REST command endpoint |
| `poll.vote` | `id, pollId, optionIds` | |

### Server → client

| `t` | Fields | Notes |
|---|---|---|
| `ready` | `userId, serverTime, presence: { userId: state }[]` | Sent right after upgrade |
| `pong` | | |
| `ack` | see above | |
| `message.created` | `message: MessageDto` | |
| `message.updated` | `message: MessageDto` | Edit, delete, attachment change |
| `reaction.updated` | `channelId, messageId, reactions: { emoji, userIds[] }[]` | Full set for that message |
| `poll.updated` | `channelId, messageId, poll: PollDto` | |
| `typing` | `channelId, userId, state` | Client expires indicators after 5 s |
| `presence.updated` | `userId, state` | |
| `read.updated` | `channelId, userId, messageId` | |
| `unread.updated` | `channelId, unreadCount, mentionCount` | Sent to the affected user only |
| `channel.created` / `channel.updated` | `channel: ChannelDto` | |
| `channel.removed` | `channelId` | Deleted, or the user lost access |
| `command.result` | `id, kind: 'ephemeral', text` | Visible only to the invoker |
| `notification.created` | `notification: NotificationDto` | From the notification pipeline |
| `notification.updated` | `notificationId, readAt?, acknowledgedAt?` | |
| `session.revoked` | | Followed by close code `4001` |
| `error` | `code, message` | Protocol-level problems. Close code `4002` for fatal |

### Close codes

| Code | Meaning | Client behavior |
|---|---|---|
| 1000/1001 | Normal | Reconnect with backoff |
| 4001 | Session revoked or user disabled | Go to login. Do not retry |
| 4002 | Protocol violation | Log, reconnect once, then surface an error |
| 4003 | Origin rejected | Do not retry |

### Handshake and auth

1. Browser opens `GET /api/v1/ws` with the session cookie.
2. Worker validates the session (same middleware as REST), checks `Origin`, and forwards the upgrade to `USER_DO.idFromName(user.id)` adding trusted headers (`x-user-id`, `x-session-id`, `x-user-role`).
3. `UserDO` accepts the socket and sends `ready`.

### Reconnect and backfill

- Client reconnects with exponential backoff and jitter: 0.5 s, 1 s, 2 s, 4 s, … max 30 s.
- After `ready`, for every open or recently viewed channel the client calls `GET /channels/:id/messages?after=<lastKnownMessageId>` until `hasMoreAfter` is false, de-duplicating by message id. It then refreshes `GET /channels` for unread counts.
- The REST history endpoint is the single backfill path. There is no WS "resync" frame.

## 5. Read receipts, unread counts, typing, presence

- `channel_members.last_read_message_id` only moves forward. The client sends `read` when the channel is visible, the window is focused, and the newest message is in view.
- `read.updated` is broadcast to the channel's members. The UI shows "Seen by" avatars at the latest read position in DMs and in channels with 10 or fewer members. Larger channels show no per-user receipts.
- `unreadCount` = non-deleted messages with `id > last_read_message_id` and `author_id <> me`. Cap display at 99+. `mentionCount` = unread messages that mention me or `@all` (via `message_mentions`).
- Marking a channel read also marks the related `mention` notifications read (see `NOTIFICATIONS_AND_EVENTS.md`).
- Typing is ephemeral: never persisted, relayed by `ChannelDO` only to members' `UserDO`s that have live sockets.
- Muted channels (`channel_members.muted = 1`) still count unread but produce no push for `@all`. Direct `@user` mentions and DMs still notify.

## 6. Mentions and references

### Token format

Message bodies are plain text with a small Markdown subset (bold, italic, strike, inline code, fenced code, links, blockquote, lists). Mentions are stored as inline tokens:

| Token | Meaning |
|---|---|
| `<@user:01H…>` | A team member |
| `<@all>` | Everyone in the channel |
| `<@task:01H…>` | A task |
| `<@milestone:01H…>` | A milestone |
| `<@document:01H…>` | A document |
| `<@note:01H…>` | A note |

The server parses tokens with a single shared function in `packages/shared/src/mentions.ts` (also used for task comments), validates them, and writes `message_mentions`. The client renders tokens as chips after resolving labels via `POST /mentions/resolve` (batched, cached, invalidated by `channel.updated` and item rename events).

### Validation at send time (reject with `422 validation_failed`, details list the bad tokens)

- `user`: target is an active user and a member of the channel.
- `all`: allowed in channels with 2 or more members; not in DMs.
- `task`, `milestone`, `document`, `note`: allowed only where **every channel member** can read the item:
  - project channel: item is `public` and belongs to that project;
  - side chat: the parent item itself, or public items in the parent's project;
  - workspace channel and DM: not allowed (the audience may not have access).
- Sender must be able to read the target.

### Autocomplete (`GET /mentions/search`)

Returns only candidates that would pass the validation above for the given `channelId`. Users first, then items grouped by type. Debounce 150 ms client-side.

### Notification effects

- `<@user:X>` → `mention` notification to X (unless X is the author).
- `<@all>` → `mention` notification to every other channel member.
- Item mentions do not notify, but they are stored so items can later show "mentioned in" backlinks (not in MVP UI).

## 7. Slash commands

### Registry design (extensible)

```
packages/shared/src/commands/
  types.ts        CommandDefinition, CommandResult, ParseResult
  registry.ts     export const commands: CommandDefinition[] (lists all)
  task.ts  poll.ts  remind.ts      one file per command: name, description, usage, examples,
                                   availableIn: ChannelKind[], parseArgs(raw) → Zod-validated args
apps/api/src/services/commands/
  index.ts        handler map: name → (ctx, args) => Promise<CommandResult>
  task.ts  poll.ts  remind.ts
```

```ts
interface CommandDefinition<A> {
  name: string;                        // 'task'
  description: string;
  usage: string;                       // '/task <title> [@user] [due:YYYY-MM-DD] [p:high]'
  availableIn: ChannelKind[];
  parseArgs(raw: string): { ok: true; args: A } | { ok: false; message: string };
}
type CommandResult =
  | { kind: 'message'; message: MessageDto }          // posts to the channel
  | { kind: 'ephemeral'; text: string }               // only the invoker sees it
  | { kind: 'none' };
```

Adding a command = one shared definition file, one API handler, one line in each registry. The client composer reads the shared registry directly to show the `/` palette and inline usage help. The server re-parses and re-validates every command. Nothing from the client is trusted.

Execution endpoint: `POST /channels/:id/commands/:name` or the `command.run` WS frame. The composer sends the raw text after the command name.

### `/task`

Usage: `/task <title> [<@user:ID>] [due:<date>] [p:<priority>]`

- `due:` accepts `YYYY-MM-DD`, `today`, `tomorrow`, `+Nd` (user's timezone).
- `p:` accepts `urgent|high|medium|low`.
- In a **project channel** → creates a public task in that project, status `todo`, assignee from the mention token if present.
- In a **side chat** whose parent is a task in a project → same as project channel, linked to that project.
- Elsewhere (workspace channel, DM, personal side chat) → creates a **private personal task** for the invoker (ASSUMPTION O13). An assignee token is rejected.
- Result: a `system` message authored by the invoker with body `created <@task:ID>`, rendered as "Maria created task [chip]".

### `/poll`

Usage: `/poll "Question" "Option A" "Option B" ["Option C" …] [--multi] [--closes <duration>]`

- 2 to 10 options. Quoted strings. Duration like `30m`, `2h`, `1d`, max 14 days.
- Result: a message with `kind = 'poll'`, body = question, plus `polls` and `poll_options` rows.
- Voting: `POST /polls/:id/votes` replaces the user's choices. Single-choice polls reject more than one option. Votes are visible (not anonymous).
- Closing: poll creator or admin, or automatically at `closes_at` (checked lazily on read and by the per-minute cron).
- Updates broadcast `poll.updated`.

### `/remind`

Usage: `/remind me <when> <text>` where `<when>` is one of:

| Form | Example |
|---|---|
| `in <n><unit>` (m, h, d, w) | `in 30m`, `in 2h` |
| `at HH:MM` (next occurrence, user's timezone) | `at 15:00` |
| `tomorrow [HH:MM]` | `tomorrow 9:00` (default 09:00) |
| `on YYYY-MM-DD [HH:MM]` | `on 2026-12-24 10:00` |

- A small deterministic parser. No natural-language library in the MVP.
- Only `me` is supported (reminding others is out of scope).
- Result: `ephemeral` "Reminder set for Thu 15:00" visible only to the invoker. Creates a `reminders` row linked to the source channel.
- Delivery: per-minute cron finds due reminders, sets `status = 'sent'`, and creates a `reminder.due` notification (critical). See `NOTIFICATIONS_AND_EVENTS.md`.

### Unknown or invalid commands

The composer shows inline usage help and does not send. If the server rejects (unknown command, bad args), return `command.result` ephemeral with the usage string. The message is never posted.

### How to add a command

1. Add one definition file in `packages/shared/src/commands/` exporting a `CommandDefinition` (name, description, usage, examples, `availableIn`, `parseArgs`) and list it in `registry.ts`.
2. Add one handler in `apps/api/src/services/commands/` and list it in the `commandHandlers` map in `index.ts`. Handlers receive already-parsed args; they never read raw client input.
3. Optionally add a preview method to the definition; the composer uses it for the inline validation summary.

The client palette reads the shared registry directly, so usage text and availability cannot drift from the server. A test can prove extension by calling `createCommandExecutor([...commands, dummy], { ...commandHandlers, dummy })`.

## 8. Side chats

- Created from a task, milestone or document via `POST /side-chats`. Name defaults to the parent's title.
- Lifecycle: `archived_at` hides it from the default channel list. Archive and unarchive by creator or admin. Delete (soft) by creator or admin.
- If the parent is soft-deleted, its side chats are archived automatically.
- Membership mirrors the parent audience and is re-synced when project membership changes. Personal-parent side chats have only the creator.
- The UI shows side chats under their parent (task drawer "Chat" tab) and in the channel list under a "Side chats" group.
- AI later: the participant type will be added to `channel_members` and `messages` without changing existing rows. Do not build any AI hooks beyond keeping `messages.author_id` nullable.

## 9. Failure modes and scaling notes

| Situation | Behavior |
|---|---|
| D1 write fails | Client gets an error ack. Nothing broadcast. Client shows "failed, retry" using the same `clientMsgId` |
| `ChannelDO` evicted or restarted | Re-created on next call from D1. No message loss |
| Socket drops mid-send | Client retries with the same `clientMsgId` after reconnect. Duplicates are impossible |
| Member removed from a channel | Service calls `ChannelDO.invalidateMembers()` and `UserDO` of the removed user receives `channel.removed`. The next write from that user is rejected |
| Fan-out to an offline user | Nothing to deliver. They backfill via REST. Push is the notification pipeline's job |
| Presence fan-out | Direct `UserDO` → `UserDO` for up to about 10 users. If the team grows, introduce a singleton `PresenceDO` |

## 10. Search in chat

`GET /search?types=messages` and the channel-scoped search box use `messages_fts` joined to `channel_members` for the actor. Results link to `/chat/<channelId>?around=<messageId>`, which loads history with `around`.
