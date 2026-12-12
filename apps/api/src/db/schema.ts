import { sql } from 'drizzle-orm';
import {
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

// Chat containers. Only the channel tables land now (T011); messages arrive in
// T040. `channels.project_id` gets its foreign key when T020 creates `projects`;
// SQLite cannot reference a table that does not exist yet.
export const channels = sqliteTable(
  'channels',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    projectId: text('project_id'),
    name: text('name'),
    topic: text('topic').notNull().default(''),
    parentType: text('parent_type'),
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
