import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/** Identity tables from `docs/DATA_MODEL.md` §2. */

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull().unique(),
    name: text('name').notNull(),
    avatarUrl: text('avatar_url'),
    role: text('role', { enum: ['admin', 'member'] })
      .notNull()
      .default('member'),
    status: text('status', { enum: ['active', 'disabled'] })
      .notNull()
      .default('active'),
    timezone: text('timezone').notNull().default('UTC'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    lastLoginAt: integer('last_login_at'),
    disabledAt: integer('disabled_at'),
  },
  (table) => [
    check('users_role_check', sql`${table.role} in ('admin', 'member')`),
    check('users_status_check', sql`${table.status} in ('active', 'disabled')`),
  ],
);

export const oauthIdentities = sqliteTable(
  'oauth_identities',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['google'] }).notNull(),
    providerSubject: text('provider_subject').notNull(),
    email: text('email').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    check('oauth_identities_provider_check', sql`${table.provider} in ('google')`),
    unique('uq_oauth_identities_provider_subject').on(table.provider, table.providerSubject),
    unique('uq_oauth_identities_user_provider').on(table.userId, table.provider),
  ],
);

export const invites = sqliteTable(
  'invites',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    invitedBy: text('invited_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    lastSentAt: integer('last_sent_at'),
    sendCount: integer('send_count').notNull().default(0),
    acceptedAt: integer('accepted_at'),
    acceptedUserId: text('accepted_user_id').references(() => users.id),
    revokedAt: integer('revoked_at'),
  },
  (table) => [
    // At most one open invite per email.
    uniqueIndex('uq_invites_open_email')
      .on(table.email)
      .where(sql`${table.acceptedAt} is null and ${table.revokedAt} is null`),
  ],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: integer('created_at').notNull(),
    lastUsedAt: integer('last_used_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    revokedAt: integer('revoked_at'),
    userAgent: text('user_agent'),
    country: text('country'),
  },
  (table) => [index('ix_sessions_user').on(table.userId, table.revokedAt)],
);

export type UserRow = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type OauthIdentityRow = typeof oauthIdentities.$inferSelect;
export type InviteRow = typeof invites.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;

export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    status: text('status', { enum: ['active', 'archived'] })
      .notNull()
      .default('active'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    archivedAt: integer('archived_at'),
  },
  (table) => [check('projects_status_check', sql`${table.status} in ('active', 'archived')`)],
);

export const projectMembers = sqliteTable(
  'project_members',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    addedBy: text('added_by')
      .notNull()
      .references(() => users.id),
    addedAt: integer('added_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index('ix_project_members_user').on(table.userId),
  ],
);

export type ProjectRow = typeof projects.$inferSelect;
export type ProjectMemberRow = typeof projectMembers.$inferSelect;

export const milestones = sqliteTable(
  'milestones',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    dueDate: text('due_date'),
    status: text('status', { enum: ['open', 'completed'] })
      .notNull()
      .default('open'),
    completedAt: integer('completed_at'),
    position: text('position').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('ix_milestones_project').on(table.projectId, table.deletedAt, table.position),
    check('ck_milestones_status', sql`${table.status} IN ('open','completed')`),
  ],
);

export type MilestoneRow = typeof milestones.$inferSelect;

export const tasks = sqliteTable(
  'tasks',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projects.id),
    milestoneId: text('milestone_id').references(() => milestones.id),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    status: text('status', { enum: ['todo', 'in_progress', 'in_review', 'done'] })
      .notNull()
      .default('todo'),
    priority: text('priority', { enum: ['urgent', 'high', 'medium', 'low'] })
      .notNull()
      .default('medium'),
    assigneeId: text('assignee_id').references(() => users.id),
    dueDate: text('due_date'),
    position: text('position').notNull(),
    visibility: text('visibility', { enum: ['private', 'public'] })
      .notNull()
      .default('public'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    version: integer('version').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    completedAt: integer('completed_at'),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('ix_tasks_project_status')
      .on(table.projectId, table.status, table.position)
      .where(sql`deleted_at IS NULL`),
    index('ix_tasks_assignee')
      .on(table.assigneeId, table.status)
      .where(sql`deleted_at IS NULL`),
    index('ix_tasks_milestone')
      .on(table.milestoneId)
      .where(sql`deleted_at IS NULL`),
    index('ix_tasks_owner')
      .on(table.createdBy, table.projectId)
      .where(sql`deleted_at IS NULL`),
    index('ix_tasks_due')
      .on(table.dueDate)
      .where(sql`deleted_at IS NULL AND due_date IS NOT NULL`),
    check('ck_tasks_status', sql`${table.status} IN ('todo','in_progress','in_review','done')`),
    check('ck_tasks_priority', sql`${table.priority} IN ('urgent','high','medium','low')`),
    check('ck_tasks_visibility', sql`${table.visibility} IN ('private','public')`),
    check(
      'ck_tasks_project_or_private',
      sql`${table.projectId} IS NOT NULL OR ${table.visibility} = 'private'`,
    ),
    check(
      'ck_tasks_milestone_project',
      sql`${table.milestoneId} IS NULL OR ${table.projectId} IS NOT NULL`,
    ),
    check(
      'ck_tasks_private_assignee',
      sql`${table.visibility} = 'public' OR ${table.assigneeId} IS NULL OR ${table.assigneeId} = ${table.createdBy}`,
    ),
  ],
);

export type TaskRow = typeof tasks.$inferSelect;

export const taskComments = sqliteTable(
  'task_comments',
  {
    id: text('id').primaryKey(),
    taskId: text('task_id')
      .notNull()
      .references(() => tasks.id),
    authorId: text('author_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    createdAt: integer('created_at').notNull(),
    editedAt: integer('edited_at'),
    deletedAt: integer('deleted_at'),
  },
  (table) => [index('ix_task_comments_task').on(table.taskId, table.id)],
);

export type TaskCommentRow = typeof taskComments.$inferSelect;

export const todos = sqliteTable(
  'todos',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id),
    taskId: text('task_id').references(() => tasks.id),
    text: text('text').notNull(),
    done: integer('done', { mode: 'boolean' }).notNull().default(false),
    dueDate: text('due_date'),
    position: text('position').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    doneAt: integer('done_at'),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('ix_todos_owner')
      .on(table.ownerId, table.taskId, table.position)
      .where(sql`deleted_at IS NULL`),
  ],
);

export type TodoRow = typeof todos.$inferSelect;

/** Shared folder tree for notes and documents (`DATA_MODEL.md` §4, D37). */
export const folders = sqliteTable(
  'folders',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['note', 'document'] }).notNull(),
    projectId: text('project_id').references(() => projects.id),
    parentId: text('parent_id').references((): AnySQLiteColumn => folders.id),
    name: text('name').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('ix_folders_scope')
      .on(table.kind, table.projectId, table.parentId)
      .where(sql`deleted_at IS NULL`),
    index('ix_folders_owner')
      .on(table.kind, table.createdBy)
      .where(sql`deleted_at IS NULL`),
    check('ck_folders_kind', sql`${table.kind} IN ('note','document')`),
    check('ck_folders_parent', sql`${table.parentId} IS NULL OR ${table.parentId} <> ${table.id}`),
  ],
);

export type FolderRow = typeof folders.$inferSelect;

export const notes = sqliteTable(
  'notes',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projects.id),
    folderId: text('folder_id').references(() => folders.id),
    visibility: text('visibility', { enum: ['private', 'public'] })
      .notNull()
      .default('public'),
    title: text('title').notNull(),
    bodyMd: text('body_md').notNull().default(''),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    lastEditedBy: text('last_edited_by')
      .notNull()
      .references(() => users.id),
    version: integer('version').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('ix_notes_project')
      .on(table.projectId, table.updatedAt)
      .where(sql`deleted_at IS NULL`),
    index('ix_notes_folder')
      .on(table.folderId, table.updatedAt)
      .where(sql`deleted_at IS NULL`),
    index('ix_notes_owner')
      .on(table.createdBy, table.updatedAt)
      .where(sql`deleted_at IS NULL`),
    check('ck_notes_visibility', sql`${table.visibility} IN ('private','public')`),
    check(
      'ck_notes_project_or_private',
      sql`${table.projectId} IS NOT NULL OR ${table.visibility} = 'private'`,
    ),
  ],
);

export type NoteRow = typeof notes.$inferSelect;

export const files = sqliteTable('files', {
  id: text('id').primaryKey(),
  r2Key: text('r2_key').notNull().unique(),
  name: text('name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  uploadedBy: text('uploaded_by')
    .notNull()
    .references(() => users.id),
  createdAt: integer('created_at').notNull(),
  deletedAt: integer('deleted_at'),
});

export type FileRow = typeof files.$inferSelect;

export const documents = sqliteTable(
  'documents',
  {
    id: text('id').primaryKey(),
    fileId: text('file_id')
      .notNull()
      .unique()
      .references(() => files.id),
    projectId: text('project_id').references(() => projects.id),
    folderId: text('folder_id').references(() => folders.id),
    visibility: text('visibility', { enum: ['private', 'public'] })
      .notNull()
      .default('public'),
    name: text('name').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('ix_documents_project')
      .on(table.projectId, table.createdAt)
      .where(sql`deleted_at IS NULL`),
    index('ix_documents_folder')
      .on(table.folderId, table.createdAt)
      .where(sql`deleted_at IS NULL`),
    index('ix_documents_owner')
      .on(table.createdBy, table.createdAt)
      .where(sql`deleted_at IS NULL`),
    check('ck_documents_visibility', sql`${table.visibility} IN ('private','public')`),
    check(
      'ck_documents_project_or_private',
      sql`${table.projectId} IS NOT NULL OR ${table.visibility} = 'private'`,
    ),
  ],
);

export type DocumentRow = typeof documents.$inferSelect;

/** Project or personal calendar events (`DATA_MODEL.md` §6). */
export const calendarEvents = sqliteTable(
  'calendar_events',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projects.id),
    visibility: text('visibility', { enum: ['private', 'public'] })
      .notNull()
      .default('public'),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    location: text('location').notNull().default(''),
    meetingUrl: text('meeting_url'),
    startsAt: integer('starts_at').notNull(),
    endsAt: integer('ends_at').notNull(),
    allDay: integer('all_day', { mode: 'boolean' }).notNull().default(false),
    timezone: text('timezone').notNull().default('UTC'),
    status: text('status', { enum: ['scheduled', 'cancelled'] })
      .notNull()
      .default('scheduled'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    version: integer('version').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    cancelledAt: integer('cancelled_at'),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    index('ix_events_range')
      .on(table.startsAt, table.endsAt)
      .where(sql`deleted_at IS NULL`),
    index('ix_events_project')
      .on(table.projectId, table.startsAt)
      .where(sql`deleted_at IS NULL`),
    check('ck_calendar_events_visibility', sql`${table.visibility} IN ('private','public')`),
    check('ck_calendar_events_status', sql`${table.status} IN ('scheduled','cancelled')`),
    check('ck_calendar_events_range', sql`${table.endsAt} >= ${table.startsAt}`),
    check(
      'ck_calendar_events_project_or_private',
      sql`${table.projectId} IS NOT NULL OR ${table.visibility} = 'private'`,
    ),
  ],
);

export type CalendarEventRow = typeof calendarEvents.$inferSelect;

export const calendarEventAttendees = sqliteTable(
  'calendar_event_attendees',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => calendarEvents.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    response: text('response', { enum: ['pending', 'accepted', 'declined'] })
      .notNull()
      .default('pending'),
    respondedAt: integer('responded_at'),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.userId] }),
    check(
      'ck_calendar_event_attendees_response',
      sql`${table.response} IN ('pending','accepted','declined')`,
    ),
  ],
);

export type CalendarEventAttendeeRow = typeof calendarEventAttendees.$inferSelect;

export const calendarEventReminders = sqliteTable(
  'calendar_event_reminders',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => calendarEvents.id, { onDelete: 'cascade' }),
    offsetMinutes: integer('offset_minutes').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.offsetMinutes] }),
    check('ck_calendar_event_reminders_offset', sql`${table.offsetMinutes} BETWEEN 0 AND 10080`),
  ],
);

export type CalendarEventReminderRow = typeof calendarEventReminders.$inferSelect;

/** Dispatch log that prevents duplicate reminders (T066). */
export const calendarReminderDispatches = sqliteTable(
  'calendar_reminder_dispatches',
  {
    eventId: text('event_id').notNull(),
    userId: text('user_id').notNull(),
    offsetMinutes: integer('offset_minutes').notNull(),
    startsAtSnapshot: integer('starts_at_snapshot').notNull(),
    sentAt: integer('sent_at').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.eventId, table.userId, table.offsetMinutes, table.startsAtSnapshot],
    }),
  ],
);

export type CalendarReminderDispatchRow = typeof calendarReminderDispatches.$inferSelect;

// Activity events: the internal "something happened" record. `project_id` gets
// its foreign key when the projects table lands in T020.
export const activityEvents = sqliteTable(
  'activity_events',
  {
    id: text('id').primaryKey(),
    type: text('type').notNull(),
    actorId: text('actor_id').references(() => users.id),
    projectId: text('project_id'),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    audience: text('audience', { enum: ['project', 'user', 'admins'] }).notNull(),
    audienceUserId: text('audience_user_id').references(() => users.id),
    payload: text('payload').notNull().default('{}'),
    createdAt: integer('created_at').notNull(),
    processedAt: integer('processed_at'),
  },
  (table) => [
    check('activity_audience_check', sql`${table.audience} in ('project', 'user', 'admins')`),
    check(
      'activity_user_audience_check',
      sql`${table.audience} <> 'user' or ${table.audienceUserId} is not null`,
    ),
    index('ix_activity_project').on(table.projectId, table.id),
    index('ix_activity_user').on(table.audienceUserId, table.id),
  ],
);

export type ActivityEventRow = typeof activityEvents.$inferSelect;

// Chat containers. Only the channel tables land now (T011); messages arrive in
// T040. `channels.project_id` gets its foreign key when T020 creates `projects`;
// SQLite cannot reference a table that does not exist yet.
export const channels = sqliteTable(
  'channels',
  {
    id: text('id').primaryKey(),
    kind: text('kind', { enum: ['project', 'workspace', 'dm', 'side'] }).notNull(),
    projectId: text('project_id'),
    name: text('name'),
    topic: text('topic').notNull().default(''),
    parentType: text('parent_type', { enum: ['task', 'milestone', 'document'] }),
    parentId: text('parent_id'),
    dmKey: text('dm_key').unique(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    lastMessageId: text('last_message_id'),
    archivedAt: integer('archived_at'),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    check('channels_kind_check', sql`${table.kind} in ('project','workspace','dm','side')`),
    check(
      'channels_parent_type_check',
      sql`${table.parentType} is null or ${table.parentType} in ('task','milestone','document')`,
    ),
    check(
      'channels_project_check',
      sql`${table.kind} <> 'project' or (${table.projectId} is not null and ${table.name} is not null)`,
    ),
    check(
      'channels_workspace_check',
      sql`${table.kind} <> 'workspace' or (${table.projectId} is null and ${table.name} is not null)`,
    ),
    check(
      'channels_dm_check',
      sql`${table.kind} <> 'dm' or (${table.dmKey} is not null and ${table.projectId} is null)`,
    ),
    check(
      'channels_side_check',
      sql`${table.kind} <> 'side' or (${table.parentType} is not null and ${table.parentId} is not null)`,
    ),
    uniqueIndex('uq_channels_workspace_name')
      .on(sql`lower(${table.name})`)
      .where(sql`${table.kind} = 'workspace' and ${table.deletedAt} is null`),
    uniqueIndex('uq_channels_project_name')
      .on(table.projectId, sql`lower(${table.name})`)
      .where(sql`${table.kind} = 'project' and ${table.deletedAt} is null`),
    index('ix_channels_project')
      .on(table.projectId)
      .where(sql`${table.kind} = 'project' and ${table.deletedAt} is null`),
    index('ix_channels_side_parent')
      .on(table.parentType, table.parentId)
      .where(sql`${table.kind} = 'side' and ${table.deletedAt} is null`),
  ],
);

export const channelMembers = sqliteTable(
  'channel_members',
  {
    channelId: text('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    joinedAt: integer('joined_at').notNull(),
    lastReadMessageId: text('last_read_message_id'),
    muted: integer('muted').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.channelId, table.userId] }),
    index('ix_channel_members_user').on(table.userId),
  ],
);

export type ChannelRow = typeof channels.$inferSelect;
export type ChannelMemberRow = typeof channelMembers.$inferSelect;

/** Persisted chat messages (`docs/DATA_MODEL.md` §5). */
export const messages = sqliteTable(
  'messages',
  {
    id: text('id').primaryKey(),
    channelId: text('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => users.id),
    kind: text('kind', { enum: ['user', 'system', 'poll'] })
      .notNull()
      .default('user'),
    body: text('body').notNull(),
    clientMsgId: text('client_msg_id'),
    createdAt: integer('created_at').notNull(),
    editedAt: integer('edited_at'),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    check('messages_kind_check', sql`${table.kind} in ('user','system','poll')`),
    index('ix_messages_channel').on(table.channelId, table.id),
    uniqueIndex('uq_messages_idem')
      .on(table.channelId, table.authorId, table.clientMsgId)
      .where(sql`${table.clientMsgId} is not null`),
  ],
);

export type MessageRow = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;

/** Files and shared documents attached to a message. */
export const messageAttachments = sqliteTable(
  'message_attachments',
  {
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    fileId: text('file_id')
      .notNull()
      .references(() => files.id),
    documentId: text('document_id').references(() => documents.id),
    position: integer('position').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.messageId, table.fileId] })],
);

export type MessageAttachmentRow = typeof messageAttachments.$inferSelect;

/** Parsed mention tokens; parsing lands in T044. */
export const messageMentions = sqliteTable(
  'message_mentions',
  {
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    targetType: text('target_type', {
      enum: ['user', 'all', 'task', 'milestone', 'document', 'note'],
    }).notNull(),
    targetId: text('target_id').notNull().default(''),
  },
  (table) => [
    primaryKey({ columns: [table.messageId, table.targetType, table.targetId] }),
    check(
      'message_mentions_target_type_check',
      sql`${table.targetType} in ('user','all','task','milestone','document','note')`,
    ),
    index('ix_mentions_target').on(table.targetType, table.targetId),
  ],
);

export type MessageMentionRow = typeof messageMentions.$inferSelect;

export const messageReactions = sqliteTable(
  'message_reactions',
  {
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    emoji: text('emoji').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.messageId, table.userId, table.emoji] })],
);

export type MessageReactionRow = typeof messageReactions.$inferSelect;

/** Visible polls attached to one `kind = 'poll'` message (`docs/DATA_MODEL.md` §5). */
export const polls = sqliteTable(
  'polls',
  {
    id: text('id').primaryKey(),
    messageId: text('message_id')
      .notNull()
      .unique()
      .references(() => messages.id, { onDelete: 'cascade' }),
    question: text('question').notNull(),
    multiChoice: integer('multi_choice', { mode: 'boolean' }).notNull().default(false),
    closesAt: integer('closes_at'),
    closedAt: integer('closed_at'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
  },
  (table) => [check('polls_multi_choice_check', sql`${table.multiChoice} in (0,1)`)],
);

export type PollRow = typeof polls.$inferSelect;
export type NewPoll = typeof polls.$inferInsert;

export const pollOptions = sqliteTable(
  'poll_options',
  {
    id: text('id').primaryKey(),
    pollId: text('poll_id')
      .notNull()
      .references(() => polls.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    position: integer('position').notNull(),
  },
  (table) => [
    check('poll_options_position_check', sql`${table.position} >= 0`),
    index('ix_poll_options_poll').on(table.pollId, table.position),
  ],
);

export type PollOptionRow = typeof pollOptions.$inferSelect;

export const pollVotes = sqliteTable(
  'poll_votes',
  {
    pollId: text('poll_id')
      .notNull()
      .references(() => polls.id, { onDelete: 'cascade' }),
    optionId: text('option_id')
      .notNull()
      .references(() => pollOptions.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.optionId, table.userId] }),
    index('ix_poll_votes_poll_user').on(table.pollId, table.userId),
  ],
);

export type PollVoteRow = typeof pollVotes.$inferSelect;

/** Personal reminders created by `/remind` (`docs/DATA_MODEL.md` §5). */
export const reminders = sqliteTable(
  'reminders',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    text: text('text').notNull(),
    remindAt: integer('remind_at').notNull(),
    status: text('status', { enum: ['pending', 'sent', 'acknowledged', 'cancelled'] })
      .notNull()
      .default('pending'),
    sourceChannelId: text('source_channel_id').references(() => channels.id),
    sourceMessageId: text('source_message_id'),
    createdAt: integer('created_at').notNull(),
    sentAt: integer('sent_at'),
    acknowledgedAt: integer('acknowledged_at'),
  },
  (table) => [
    check(
      'reminders_status_check',
      sql`${table.status} in ('pending','sent','acknowledged','cancelled')`,
    ),
    index('ix_reminders_due')
      .on(table.remindAt)
      .where(sql`${table.status} = 'pending'`),
  ],
);

export type ReminderRow = typeof reminders.$inferSelect;
export type NewReminder = typeof reminders.$inferInsert;

/** Per-user notifications (`docs/NOTIFICATIONS_AND_EVENTS.md` §2, §4). */
export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    type: text('type').notNull(),
    critical: integer('critical', { mode: 'boolean' }).notNull().default(false),
    projectId: text('project_id').references(() => projects.id),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    actorId: text('actor_id').references(() => users.id),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    /** In-app deep link path, never an absolute URL. */
    url: text('url').notNull(),
    dedupeKey: text('dedupe_key'),
    createdAt: integer('created_at').notNull(),
    readAt: integer('read_at'),
    acknowledgedAt: integer('acknowledged_at'),
    pushSentAt: integer('push_sent_at'),
    escalationDueAt: integer('escalation_due_at'),
    emailSentAt: integer('email_sent_at'),
  },
  (table) => [
    uniqueIndex('uq_notifications_dedupe')
      .on(table.userId, table.dedupeKey)
      .where(sql`${table.dedupeKey} is not null`),
    index('ix_notifications_user').on(table.userId, table.id),
    index('ix_notifications_unread')
      .on(table.userId)
      .where(sql`${table.readAt} is null`),
    index('ix_notifications_escalation')
      .on(table.escalationDueAt)
      .where(
        sql`${table.critical} = 1 and ${table.readAt} is null and ${table.acknowledgedAt} is null and ${table.emailSentAt} is null`,
      ),
  ],
);

export type NotificationRow = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;

/** Lazy per-type preferences; absent rows fall back to `defaultPrefs`. */
export const notificationPreferences = sqliteTable(
  'notification_preferences',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    inApp: integer('in_app', { mode: 'boolean' }).notNull().default(true),
    push: integer('push', { mode: 'boolean' }).notNull().default(true),
    /** Only meaningful for critical types. */
    email: integer('email', { mode: 'boolean' }).notNull().default(true),
  },
  (table) => [primaryKey({ columns: [table.userId, table.type] })],
);

export type NotificationPreferenceRow = typeof notificationPreferences.$inferSelect;

/** Muted projects suppress push/email and badge counts (§4). */
export const projectMutes = sqliteTable(
  'project_mutes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.projectId] })],
);

export type ProjectMuteRow = typeof projectMutes.$inferSelect;

/**
 * Per-device Web Push subscriptions (`docs/DATA_MODEL.md` §7). The endpoint is
 * globally unique; a revoked session or a disabled user disables the rows
 * linked to it. Disabled rows are pruned after 30 days.
 */
export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').references(() => sessions.id, { onDelete: 'set null' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: text('user_agent'),
    createdAt: integer('created_at').notNull(),
    lastSuccessAt: integer('last_success_at'),
    failureCount: integer('failure_count').notNull().default(0),
    disabledAt: integer('disabled_at'),
  },
  (table) => [
    index('ix_push_user')
      .on(table.userId)
      .where(sql`${table.disabledAt} is null`),
  ],
);

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type NewPushSubscription = typeof pushSubscriptions.$inferInsert;

/** Outbound email log (`docs/DATA_MODEL.md` §7); never stores bodies or tokens. */
export const emailLog = sqliteTable(
  'email_log',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id),
    toEmail: text('to_email').notNull(),
    template: text('template').notNull(),
    notificationIds: text('notification_ids'),
    status: text('status').notNull(),
    providerMessageId: text('provider_message_id'),
    error: text('error'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [check('email_log_status_check', sql`${table.status} in ('queued','sent','failed')`)],
);

export type EmailLogRow = typeof emailLog.$inferSelect;
