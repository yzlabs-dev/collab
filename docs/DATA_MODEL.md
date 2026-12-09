# Data Model (D1 / SQLite)

Source of truth for the schema. The Drizzle schema in `apps/api/src/db/schema.ts` must produce equivalent tables. Things Drizzle cannot express (CHECK constraints on some versions, partial indexes, FTS5 virtual tables, triggers) go in hand-written SQL migration files next to the generated ones. Never edit a migration that has been merged. Add a new one.

## 1. Conventions

| Topic | Rule |
|---|---|
| Primary keys | `TEXT` ULID |
| Timestamps | `INTEGER` Unix ms UTC, columns end in `_at` |
| Date-only values | `TEXT` `YYYY-MM-DD`, columns end in `_date` |
| Booleans | `INTEGER` 0/1 |
| Enums | `TEXT` with a `CHECK (col IN (...))` |
| Emails | Stored lowercase and trimmed |
| Soft delete | `deleted_at INTEGER` on user-authored content. Always filter `deleted_at IS NULL` |
| Foreign keys | Declared. Join tables use `ON DELETE CASCADE`. Content tables use no cascade (soft delete only). Verify D1 FK enforcement behavior and keep tests that rely on it |
| Atomicity | D1 has no interactive transactions through the Worker binding. Use `db.batch([...])` for multi-statement atomic writes |
| Ordering | Kanban and list ordering uses a fractional-index string in `position` (lexicographic sort) |

## 2. Identity and sessions

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER,
  disabled_at INTEGER
);

CREATE TABLE oauth_identities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google')),
  provider_subject TEXT NOT NULL,          -- Google "sub"
  email TEXT NOT NULL,                      -- email at link time
  created_at INTEGER NOT NULL,
  UNIQUE (provider, provider_subject),
  UNIQUE (user_id, provider)
);

CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,          -- SHA-256 hex of the raw token
  invited_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_sent_at INTEGER,
  send_count INTEGER NOT NULL DEFAULT 0,
  accepted_at INTEGER,
  accepted_user_id TEXT REFERENCES users(id),
  revoked_at INTEGER
);
-- At most one open invite per email
CREATE UNIQUE INDEX uq_invites_open_email ON invites(email)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,          -- SHA-256 hex of the raw cookie token
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  user_agent TEXT,
  country TEXT
);
CREATE INDEX ix_sessions_user ON sessions(user_id, revoked_at);
```

Note on invites: an invite for an email that already belongs to a user is rejected by the service (409), not by a DB constraint.

## 3. Projects and work items

```sql
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  archived_at INTEGER
);

CREATE TABLE project_members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_by TEXT NOT NULL REFERENCES users(id),
  added_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX ix_project_members_user ON project_members(user_id);

CREATE TABLE milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed')),
  completed_at INTEGER,
  position TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX ix_milestones_project ON milestones(project_id, deleted_at, position);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),           -- NULL = personal task
  milestone_id TEXT REFERENCES milestones(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo'
    CHECK (status IN ('todo','in_progress','in_review','done')),
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('urgent','high','medium','low')),
  assignee_id TEXT REFERENCES users(id),
  due_date TEXT,
  position TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('private','public')),
  created_by TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  deleted_at INTEGER,
  CHECK (project_id IS NOT NULL OR visibility = 'private'),
  CHECK (milestone_id IS NULL OR project_id IS NOT NULL),
  CHECK (visibility = 'public' OR assignee_id IS NULL OR assignee_id = created_by)
);
CREATE INDEX ix_tasks_project_status ON tasks(project_id, status, position) WHERE deleted_at IS NULL;
CREATE INDEX ix_tasks_assignee ON tasks(assignee_id, status) WHERE deleted_at IS NULL;
CREATE INDEX ix_tasks_milestone ON tasks(milestone_id) WHERE deleted_at IS NULL;
CREATE INDEX ix_tasks_owner ON tasks(created_by, project_id) WHERE deleted_at IS NULL;
CREATE INDEX ix_tasks_due ON tasks(due_date) WHERE deleted_at IS NULL AND due_date IS NOT NULL;

CREATE TABLE task_comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,                                -- may contain mention tokens
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  deleted_at INTEGER
);
CREATE INDEX ix_task_comments_task ON task_comments(task_id, id);

CREATE TABLE todos (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  task_id TEXT REFERENCES tasks(id),                 -- optional parent task
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  due_date TEXT,
  position TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  done_at INTEGER,
  deleted_at INTEGER
);
CREATE INDEX ix_todos_owner ON todos(owner_id, task_id, position) WHERE deleted_at IS NULL;
```

Notes on rules the DB cannot fully express (the service layer enforces them):

- A task's `milestone_id` must belong to the same `project_id`.
- A public task's `assignee_id` must be a member of the project.
- Private tasks are excluded from all progress calculations.
- Milestone percent = `done public tasks ÷ public tasks` where `deleted_at IS NULL`. Zero tasks → 0%.
- Project progress = `completed milestones ÷ non-deleted milestones`. Zero milestones → 0%.
- Member progress (per project) = `done tasks assigned to the member ÷ public tasks assigned to the member`.

## 4. Notes, files, documents

```sql
CREATE TABLE folders (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('note','document')),
  project_id TEXT REFERENCES projects(id),           -- NULL = personal
  parent_id TEXT REFERENCES folders(id),
  name TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX ix_folders_scope ON folders(kind, project_id, parent_id) WHERE deleted_at IS NULL;
CREATE INDEX ix_folders_owner ON folders(kind, created_by) WHERE deleted_at IS NULL;

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),           -- NULL = personal
  folder_id TEXT REFERENCES folders(id),             -- NULL = root
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('private','public')),
  title TEXT NOT NULL,
  body_md TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users(id),
  last_edited_by TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  CHECK (project_id IS NOT NULL OR visibility = 'private')
);
CREATE INDEX ix_notes_project ON notes(project_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX ix_notes_folder ON notes(folder_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX ix_notes_owner ON notes(created_by, updated_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE files (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,                                -- original filename (sanitized)
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL UNIQUE REFERENCES files(id),
  project_id TEXT REFERENCES projects(id),           -- NULL = personal
  folder_id TEXT REFERENCES folders(id),             -- NULL = root
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('private','public')),
  name TEXT NOT NULL,                                -- display name, renameable
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  CHECK (project_id IS NOT NULL OR visibility = 'private')
);
CREATE INDEX ix_documents_project ON documents(project_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX ix_documents_folder ON documents(folder_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX ix_documents_owner ON documents(created_by, created_at DESC) WHERE deleted_at IS NULL;
```

Folder rules (service-enforced):

- A folder belongs to exactly one content kind (`note` or `document`) and one scope (`project_id` set, or `NULL` for personal).
- Items and folders cannot mix scopes or kinds: a note's `folder_id` must reference a non-deleted folder with `kind = 'note'` and the same `project_id`; a document's must reference `kind = 'document'` with the same `project_id`. Moving an item between folders never changes its `project_id` or `visibility`.
- A folder's `parent_id` must reference a non-deleted folder with the same kind and scope (for personal folders, the same creator), and must not be the folder itself or one of its descendants.
- Folder names are unique among non-deleted siblings (case-insensitive) in the same kind and scope (for personal folders, within the same owner).
- A folder can be deleted only when it has no non-deleted child folders, notes or documents; otherwise the service returns `409 folder_not_empty`.
- Folders are returned as a flat list ordered by `parent_id`, then `lower(name)`; the client builds the tree.
- Folder rows carry no visibility of their own: personal folders are readable only by their creator, project folders by anyone with project access. Private notes and documents inside a project folder remain author-only.

R2 key format: `files/{yyyy}/{mm}/{fileId}`. The key never contains the user filename.

A file is accessible if **any** of these is true (see `AUTH_AND_PERMISSIONS.md` §8):
(a) a document row references it and the user can read that document;
(b) a message attachment references it and the user is a member of that message's channel.

Orphan rule: a file with no document and no message attachment older than 24 hours is deleted by the hourly cron (hard delete in R2, soft delete row).

## 5. Chat

```sql
CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('project','workspace','dm','side')),
  project_id TEXT REFERENCES projects(id),
  name TEXT,                                          -- NULL for dm
  topic TEXT NOT NULL DEFAULT '',
  parent_type TEXT CHECK (parent_type IN ('task','milestone','document')),
  parent_id TEXT,
  dm_key TEXT UNIQUE,                                 -- "<lowUserId>:<highUserId>"
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_message_id TEXT,
  archived_at INTEGER,
  deleted_at INTEGER,
  CHECK (kind <> 'project' OR (project_id IS NOT NULL AND name IS NOT NULL)),
  CHECK (kind <> 'workspace' OR (project_id IS NULL AND name IS NOT NULL)),
  CHECK (kind <> 'dm' OR (dm_key IS NOT NULL AND project_id IS NULL)),
  CHECK (kind <> 'side' OR (parent_type IS NOT NULL AND parent_id IS NOT NULL))
);
CREATE UNIQUE INDEX uq_channels_workspace_name ON channels(lower(name))
  WHERE kind = 'workspace' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_channels_project_name ON channels(project_id, lower(name))
  WHERE kind = 'project' AND deleted_at IS NULL;

CREATE TABLE channel_members (
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  last_read_message_id TEXT,
  muted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (channel_id, user_id)
);
CREATE INDEX ix_channel_members_user ON channel_members(user_id);
```

`channel_members` is the single source of truth for who may read and write a channel. Services keep it in sync:

| Kind | Membership rule |
|---|---|
| `project` | All project members. Rows added and removed in the same batch as `project_members` changes |
| `workspace` | Users who joined. `#general` is auto-joined by everyone on onboarding (ASSUMPTION O12) |
| `dm` | Exactly the two users |
| `side` | Mirrors the parent's audience: project members for project items, the creator for personal items (ASSUMPTION O18) |

A daily cron reconciles drift.

```sql
CREATE TABLE messages (
  id TEXT PRIMARY KEY,                                -- monotonic ULID from ChannelDO
  channel_id TEXT NOT NULL REFERENCES channels(id),
  author_id TEXT REFERENCES users(id),                -- NULL reserved for system/agent
  kind TEXT NOT NULL DEFAULT 'user' CHECK (kind IN ('user','system','poll')),
  body TEXT NOT NULL,
  client_msg_id TEXT,
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  deleted_at INTEGER
);
CREATE INDEX ix_messages_channel ON messages(channel_id, id DESC);
CREATE UNIQUE INDEX uq_messages_idem ON messages(channel_id, author_id, client_msg_id)
  WHERE client_msg_id IS NOT NULL;

CREATE TABLE message_attachments (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  file_id TEXT NOT NULL REFERENCES files(id),
  document_id TEXT REFERENCES documents(id),          -- set when shared from a document
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (message_id, file_id)
);

CREATE TABLE message_mentions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('user','all','task','milestone','document','note')),
  target_id TEXT NOT NULL DEFAULT '',                 -- '' for target_type = 'all'
  PRIMARY KEY (message_id, target_type, target_id)
);
CREATE INDEX ix_mentions_target ON message_mentions(target_type, target_id);

CREATE TABLE message_reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE polls (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  multi_choice INTEGER NOT NULL DEFAULT 0,
  closes_at INTEGER,
  closed_at INTEGER,
  created_by TEXT NOT NULL REFERENCES users(id)
);
CREATE TABLE poll_options (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  position INTEGER NOT NULL
);
CREATE TABLE poll_votes (
  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  option_id TEXT NOT NULL REFERENCES poll_options(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (option_id, user_id)
);
CREATE INDEX ix_poll_votes_poll_user ON poll_votes(poll_id, user_id);

CREATE TABLE reminders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  remind_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sent','acknowledged','cancelled')),
  source_channel_id TEXT REFERENCES channels(id),
  source_message_id TEXT,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  acknowledged_at INTEGER
);
CREATE INDEX ix_reminders_due ON reminders(remind_at) WHERE status = 'pending';
```

Poll rules enforced in the service: single-choice polls allow at most one vote per user; 2 to 10 options; no voting after close.

Future AI participants: messages already allow `author_id` NULL with `kind = 'system'`. When agents arrive, add an `agents` table and an `author_agent_id` column. No change to existing rows is needed.

## 6. Calendar

```sql
CREATE TABLE calendar_events (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),            -- NULL = personal
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('private','public')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  meeting_url TEXT,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  created_by TEXT NOT NULL REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  cancelled_at INTEGER,
  deleted_at INTEGER,
  CHECK (ends_at >= starts_at),
  CHECK (project_id IS NOT NULL OR visibility = 'private')
);
CREATE INDEX ix_events_range ON calendar_events(starts_at, ends_at) WHERE deleted_at IS NULL;
CREATE INDEX ix_events_project ON calendar_events(project_id, starts_at) WHERE deleted_at IS NULL;

CREATE TABLE calendar_event_attendees (
  event_id TEXT NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  response TEXT NOT NULL DEFAULT 'pending' CHECK (response IN ('pending','accepted','declined')),
  responded_at INTEGER,
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE calendar_event_reminders (
  event_id TEXT NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
  offset_minutes INTEGER NOT NULL CHECK (offset_minutes BETWEEN 0 AND 10080),
  PRIMARY KEY (event_id, offset_minutes)
);

-- Prevents double-sending; re-sends if the event time changes
CREATE TABLE calendar_reminder_dispatches (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  offset_minutes INTEGER NOT NULL,
  starts_at_snapshot INTEGER NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id, offset_minutes, starts_at_snapshot)
);
```

Default reminder: one reminder at 15 minutes unless the creator chooses otherwise. Maximum 3 reminders per event.

Calendar overlays (milestone due dates, task due dates) are computed from `milestones` and `tasks`. They are not stored.

## 7. Activity, notifications, push, email

```sql
CREATE TABLE activity_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,                                 -- e.g. 'task.created'
  actor_id TEXT REFERENCES users(id),
  project_id TEXT REFERENCES projects(id),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  audience TEXT NOT NULL CHECK (audience IN ('project','user','admins')),
  audience_user_id TEXT REFERENCES users(id),         -- required when audience = 'user'
  payload TEXT NOT NULL DEFAULT '{}',                 -- JSON, small, no secrets, no private content for 'project' audience
  created_at INTEGER NOT NULL,
  CHECK (audience <> 'user' OR audience_user_id IS NOT NULL)
);
CREATE INDEX ix_activity_project ON activity_events(project_id, id DESC);
CREATE INDEX ix_activity_user ON activity_events(audience_user_id, id DESC);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  critical INTEGER NOT NULL DEFAULT 0,
  project_id TEXT REFERENCES projects(id),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  actor_id TEXT REFERENCES users(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL,                                  -- in-app deep link path
  dedupe_key TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  acknowledged_at INTEGER,
  push_sent_at INTEGER,
  escalation_due_at INTEGER,
  email_sent_at INTEGER
);
CREATE UNIQUE INDEX uq_notifications_dedupe ON notifications(user_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
CREATE INDEX ix_notifications_user ON notifications(user_id, id DESC);
CREATE INDEX ix_notifications_unread ON notifications(user_id) WHERE read_at IS NULL;
CREATE INDEX ix_notifications_escalation ON notifications(escalation_due_at)
  WHERE critical = 1 AND read_at IS NULL AND acknowledged_at IS NULL AND email_sent_at IS NULL;

CREATE TABLE notification_preferences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  in_app INTEGER NOT NULL DEFAULT 1,
  push INTEGER NOT NULL DEFAULT 1,
  email INTEGER NOT NULL DEFAULT 1,                   -- only meaningful for critical types
  PRIMARY KEY (user_id, type)
);
CREATE TABLE project_mutes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, project_id)
);

CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  last_success_at INTEGER,
  failure_count INTEGER NOT NULL DEFAULT 0,
  disabled_at INTEGER
);
CREATE INDEX ix_push_user ON push_subscriptions(user_id) WHERE disabled_at IS NULL;

CREATE TABLE email_log (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  to_email TEXT NOT NULL,
  template TEXT NOT NULL,                             -- 'invite' | 'critical_digest'
  notification_ids TEXT,                              -- JSON array, for digests
  status TEXT NOT NULL CHECK (status IN ('queued','sent','failed')),
  provider_message_id TEXT,
  error TEXT,
  created_at INTEGER NOT NULL
);
```

The preference defaults when a row is absent are defined in `NOTIFICATIONS_AND_EVENTS.md` §6.

## 8. Full-text search (FTS5)

Hand-written migration. Standalone FTS5 tables with an unindexed `ref_id`, kept in sync by triggers. Soft-deleting a row removes it from the index; undeleting is not supported.

```sql
CREATE VIRTUAL TABLE notes_fts USING fts5(ref_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE tasks_fts USING fts5(ref_id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE documents_fts USING fts5(ref_id UNINDEXED, name, tokenize = 'unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE messages_fts USING fts5(ref_id UNINDEXED, body, tokenize = 'unicode61 remove_diacritics 2');
```

Triggers (per table, shown for notes; repeat the pattern for the others):

```sql
CREATE TRIGGER notes_ai AFTER INSERT ON notes WHEN new.deleted_at IS NULL BEGIN
  INSERT INTO notes_fts(ref_id, title, body) VALUES (new.id, new.title, new.body_md);
END;
CREATE TRIGGER notes_au AFTER UPDATE ON notes BEGIN
  DELETE FROM notes_fts WHERE ref_id = old.id;
  INSERT INTO notes_fts(ref_id, title, body) SELECT new.id, new.title, new.body_md WHERE new.deleted_at IS NULL;
END;
CREATE TRIGGER notes_ad AFTER DELETE ON notes BEGIN
  DELETE FROM notes_fts WHERE ref_id = old.id;
END;
```

Search queries must **never** return a hit without applying the permission predicate (§9). Pattern: match in FTS, join to the base table, filter with the policy predicate, then `LIMIT`. Because `DELETE ... WHERE ref_id = ?` on an unindexed column scans the FTS table, verify performance at expected scale. If it matters, switch to external-content tables keyed by rowid.

Verify that D1 supports the FTS5 and trigger usage above in current docs before building, including any restrictions on exporting databases with virtual tables.

## 9. Canonical access predicates

These SQL shapes are implemented once in `apps/api/src/policy/sql.ts` and reused by every list and search query. Parameters: `:uid` (actor id), `:admin` (1 if actor is admin).

**Can access project `p`:**

```sql
(:admin = 1 OR EXISTS (
  SELECT 1 FROM project_members pm WHERE pm.project_id = p AND pm.user_id = :uid))
```

**Can read a scoped item `x`** (note, task, document, calendar event; `x.project_id`, `x.visibility`, `x.created_by`):

```sql
x.deleted_at IS NULL AND (
  (x.project_id IS NULL AND x.created_by = :uid)
  OR (
    x.project_id IS NOT NULL
    AND (:admin = 1 OR EXISTS (SELECT 1 FROM project_members pm
                               WHERE pm.project_id = x.project_id AND pm.user_id = :uid))
    AND (x.visibility = 'public' OR x.created_by = :uid)
  )
)
```

Consequences (all intentional): admins see public items of every project but never others' private items; a member removed from a project loses their own private items there until re-added; personal items are visible only to their owner.

**Can read a channel `c`:** `EXISTS (SELECT 1 FROM channel_members cm WHERE cm.channel_id = c.id AND cm.user_id = :uid)`. Admins get no special read access to channels they are not members of. They can join project channels because they can access every project, and `channel_members` rows for admins are added when they open a project. See `AUTH_AND_PERMISSIONS.md` §6.

**Todos:** `owner_id = :uid AND deleted_at IS NULL`. If `task_id` is set and the actor cannot read that task, the todo is still returned but with the task link hidden.

**Folders:** `deleted_at IS NULL AND (created_by = :uid OR (project_id IS NOT NULL AND projectAccessSql(project_id)))`. Folder visibility never widens access to the notes or documents inside it; those still use the scoped-item predicate above.

## 10. Retention and cleanup

| Data | Policy |
|---|---|
| Expired or revoked invites | Deleted 30 days after expiry or revocation |
| Expired sessions | Deleted 30 days after expiry |
| Orphaned files | Deleted after 24 hours with no reference |
| Notifications | Kept 180 days, then deleted |
| Activity events | Kept 365 days, then deleted |
| Messages, tasks, notes, documents, folders | Kept until deleted by a user or admin. Soft-deleted rows are purged after 30 days |
