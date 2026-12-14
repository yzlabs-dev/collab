import {
  AppError,
  createIdGenerator,
  type ChannelDto,
  type ChannelListQuery,
  type ChannelMemberSummary,
  type CreateChannelInput,
  type CreateSideChatInput,
  type UpdateChannelInput,
} from '@collab/shared';
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../db/client';
import {
  channelMembers,
  channels,
  documents,
  messages,
  milestones,
  projectMembers,
  projects,
  tasks,
  users,
  type ChannelMemberRow,
  type ChannelRow,
} from '../db/schema';
import type { Env } from '../env';
import {
  assertProjectWritable,
  canManageChannel,
  canRead,
  canReadChannel,
  isAdmin,
  isProtectedGeneralChannel,
  type Actor,
} from '../policy';
import { emitActivity, flushActivity } from './activity';
import { unreadCountsForChannel, unreadCountsForUser, type UnreadCounts } from './readState';
import { resolveSideChatParents, type SideChatParentView } from './sideChats';

export { archiveSideChatsForParent } from './sideChats';

const ids = createIdGenerator();

/**
 * Invalidates the channel's member cache and delivers `channel.removed` to
 * users who lost access. Call it after every mutation that changes
 * `channel_members`.
 */
export async function notifyMembershipChanged(
  env: Env,
  channelId: string,
  removedUserIds: string[] = [],
): Promise<void> {
  await env.CHANNEL_DO.get(env.CHANNEL_DO.idFromName(channelId)).invalidateMembers(removedUserIds);
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  while (current) {
    const message = (current as { message?: unknown }).message;
    if (typeof message === 'string' && message.includes('UNIQUE')) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

async function hasProjectAccess(db: Database, actor: Actor, projectId: string): Promise<boolean> {
  if (isAdmin(actor)) return true;
  const row = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, actor.id)))
    .get();
  return Boolean(row);
}

async function projectRow(db: Database, projectId: string) {
  const project = await db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (!project) throw new AppError('not_found');
  return project;
}

function memberDto(row: {
  userId: string;
  name: string;
  avatarUrl: string | null;
  joinedAt: number;
  muted: number;
  lastReadMessageId: string | null;
}): ChannelMemberSummary {
  return {
    userId: row.userId,
    name: row.name,
    avatarUrl: row.avatarUrl,
    joinedAt: row.joinedAt,
    muted: row.muted === 1,
    lastReadMessageId: row.lastReadMessageId,
  };
}

async function membersByChannel(
  db: Database,
  channelIds: string[],
): Promise<Map<string, ChannelMemberSummary[]>> {
  if (channelIds.length === 0) return new Map();
  // D1 allows at most 100 bound parameters per statement.
  const rows: {
    channelId: string;
    userId: string;
    joinedAt: number;
    muted: number;
    lastReadMessageId: string | null;
    name: string;
    avatarUrl: string | null;
  }[] = [];
  for (let index = 0; index < channelIds.length; index += 90) {
    const chunk = channelIds.slice(index, index + 90);
    rows.push(
      ...(await db
        .select({
          channelId: channelMembers.channelId,
          userId: channelMembers.userId,
          joinedAt: channelMembers.joinedAt,
          muted: channelMembers.muted,
          lastReadMessageId: channelMembers.lastReadMessageId,
          name: users.name,
          avatarUrl: users.avatarUrl,
        })
        .from(channelMembers)
        .innerJoin(users, eq(users.id, channelMembers.userId))
        .where(inArray(channelMembers.channelId, chunk))
        .orderBy(channelMembers.joinedAt, users.name)),
    );
  }

  const map = new Map<string, ChannelMemberSummary[]>();
  for (const row of rows) {
    const list = map.get(row.channelId) ?? [];
    list.push(memberDto(row));
    map.set(row.channelId, list);
  }
  return map;
}

function toDto(
  channel: ChannelRow,
  members: ChannelMemberSummary[],
  muted = false,
  counts: UnreadCounts = { unreadCount: 0, mentionCount: 0 },
  sideView?: SideChatParentView,
  preview?: { body: string; createdAt: number } | null,
): ChannelDto {
  return {
    id: channel.id,
    kind: channel.kind,
    projectId: channel.projectId,
    name: sideView ? sideView.name : channel.name,
    topic: channel.topic,
    parentType: channel.parentType,
    parentId: channel.parentId,
    parent: sideView?.parent ?? null,
    createdBy: channel.createdBy,
    createdAt: channel.createdAt,
    updatedAt: channel.updatedAt,
    lastMessageId: channel.lastMessageId,
    lastMessagePreview: preview ? preview.body.slice(0, 160) : null,
    lastMessageAt: preview?.createdAt ?? null,
    archivedAt: channel.archivedAt,
    unreadCount: counts.unreadCount,
    mentionCount: counts.mentionCount,
    muted,
    members,
  };
}

async function latestPreviews(
  db: Database,
  channelIds: string[],
): Promise<Map<string, { body: string; createdAt: number }>> {
  const entries = await Promise.all(
    channelIds.map(async (channelId) => {
      const row = await db
        .select({ body: messages.body, createdAt: messages.createdAt })
        .from(messages)
        .where(and(eq(messages.channelId, channelId), isNull(messages.deletedAt)))
        .orderBy(desc(messages.createdAt))
        .limit(1)
        .get();
      return [channelId, row ?? null] as const;
    }),
  );
  const map = new Map<string, { body: string; createdAt: number }>();
  for (const [channelId, row] of entries) {
    if (row) map.set(channelId, row);
  }
  return map;
}

async function loadChannelRow(db: Database, id: string): Promise<ChannelRow> {
  const row = await db
    .select()
    .from(channels)
    .where(and(eq(channels.id, id), isNull(channels.deletedAt)))
    .get();
  if (!row) throw new AppError('not_found');
  return row;
}

async function membership(
  db: Database,
  channelId: string,
  userId: string,
): Promise<ChannelMemberRow | undefined> {
  return db
    .select()
    .from(channelMembers)
    .where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, userId)))
    .get();
}

/** Loads a channel visible to the actor; non-members get `404`. */
async function loadVisibleChannel(
  db: Database,
  actor: Actor,
  id: string,
): Promise<{ channel: ChannelRow; member: ChannelMemberRow }> {
  const channel = await loadChannelRow(db, id);
  const member = await membership(db, channel.id, actor.id);
  if (!member) throw new AppError('not_found');
  if (!canReadChannel(actor, true)) throw new AppError('not_found');
  return { channel, member };
}

async function channelMembersFor(db: Database, channelId: string): Promise<ChannelMemberSummary[]> {
  const map = await membersByChannel(db, [channelId]);
  return map.get(channelId) ?? [];
}

/** Returns a channel DTO for a member; non-members get `404`. */
export async function getChannel(env: Env, actor: Actor, id: string): Promise<ChannelDto> {
  const db = createDb(env.DB);
  const { channel, member } = await loadVisibleChannel(db, actor, id);
  const sideView = (await resolveSideChatParents(db, actor, [channel])).get(channel.id);
  return toDto(
    channel,
    await channelMembersFor(db, channel.id),
    member.muted === 1,
    await unreadCountsForChannel(env, actor.id, channel.id),
    sideView,
  );
}

/** Every channel the actor belongs to, with live unread and mention counts. */
export async function listChannelsForUser(
  env: Env,
  actor: Actor,
  query: ChannelListQuery = { includeArchived: false },
): Promise<ChannelDto[]> {
  const db = createDb(env.DB);
  const conditions = [eq(channelMembers.userId, actor.id), isNull(channels.deletedAt)];
  if (!query.includeArchived) {
    conditions.push(isNull(channels.archivedAt));
  }
  if (query.kind) {
    conditions.push(eq(channels.kind, query.kind));
  }
  if (query.projectId) {
    conditions.push(eq(channels.projectId, query.projectId));
  }

  const rows = await db
    .select({ channel: channels, muted: channelMembers.muted })
    .from(channels)
    .innerJoin(channelMembers, eq(channelMembers.channelId, channels.id))
    .where(and(...conditions))
    .orderBy(channels.kind, channels.name);

  const members = await membersByChannel(
    db,
    rows.map((row) => row.channel.id),
  );
  const counts = await unreadCountsForUser(env, actor.id);
  const sideViews = await resolveSideChatParents(
    db,
    actor,
    rows.map((row) => row.channel),
  );
  const previews = await latestPreviews(
    db,
    rows.map((row) => row.channel.id),
  );
  return rows.map((row) =>
    toDto(
      row.channel,
      members.get(row.channel.id) ?? [],
      row.muted === 1,
      counts.get(row.channel.id),
      sideViews.get(row.channel.id),
      previews.get(row.channel.id),
    ),
  );
}

/** Workspace channels the actor has not joined yet. */
export async function browseWorkspaceChannels(env: Env, actor: Actor): Promise<ChannelDto[]> {
  const db = createDb(env.DB);
  const rows = await db
    .select()
    .from(channels)
    .leftJoin(
      channelMembers,
      and(eq(channelMembers.channelId, channels.id), eq(channelMembers.userId, actor.id)),
    )
    .where(
      and(
        eq(channels.kind, 'workspace'),
        isNull(channels.deletedAt),
        isNull(channels.archivedAt),
        isNull(channelMembers.userId),
      ),
    )
    .orderBy(channels.name);

  const members = await membersByChannel(
    db,
    rows.map((row) => row.channels.id),
  );
  return rows.map((row) => toDto(row.channels, members.get(row.channels.id) ?? []));
}

async function assertNameAvailable(
  db: Database,
  kind: 'workspace' | 'project',
  projectId: string | null,
  name: string,
  excludeId?: string,
): Promise<void> {
  const conditions = [
    eq(channels.kind, kind),
    isNull(channels.deletedAt),
    sql`lower(${channels.name}) = lower(${name})`,
  ];
  if (kind === 'project') {
    conditions.push(eq(channels.projectId, projectId!));
  }
  if (excludeId) {
    conditions.push(ne(channels.id, excludeId));
  }
  const existing = await db
    .select({ id: channels.id })
    .from(channels)
    .where(and(...conditions))
    .get();
  if (existing) {
    throw new AppError('name_taken');
  }
}

/**
 * Creates a workspace channel (any member) or a project channel (any project
 * member, or an admin with project access). Names are unique per scope,
 * case-insensitively.
 */
export async function createChannel(
  env: Env,
  ctx: unknown,
  actor: Actor,
  input: CreateChannelInput,
): Promise<ChannelDto> {
  const db = createDb(env.DB);
  const now = Date.now();
  const channelId = ids.ulid();
  const memberIds = new Set<string>([actor.id]);
  let projectId: string | null = null;

  if (input.kind === 'project') {
    projectId = input.projectId!;
    const project = await projectRow(db, projectId);
    if (!(await hasProjectAccess(db, actor, projectId))) throw new AppError('not_found');
    assertProjectWritable(project);
    await assertNameAvailable(db, 'project', projectId, input.name);
    const rows = await db
      .select({ userId: projectMembers.userId })
      .from(projectMembers)
      .where(eq(projectMembers.projectId, projectId));
    for (const row of rows) memberIds.add(row.userId);
  } else {
    await assertNameAvailable(db, 'workspace', null, input.name);
  }

  const activity = projectId
    ? emitActivity(env, ctx, {
        type: 'channel.created',
        actorId: actor.id,
        projectId,
        entityType: 'channel',
        entityId: channelId,
        payload: { name: input.name },
      })
    : null;

  const statements: BatchItem<'sqlite'>[] = [
    db.insert(channels).values({
      id: channelId,
      kind: input.kind,
      projectId,
      name: input.name,
      topic: input.topic,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    }),
    db
      .insert(channelMembers)
      .values([...memberIds].map((userId) => ({ channelId, userId, joinedAt: now }))),
  ];
  if (activity) statements.push(activity.insert);

  try {
    await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('name_taken');
    throw error;
  }
  if (activity) await flushActivity(env, ctx, [activity.id]);
  await notifyMembershipChanged(env, channelId);
  return getChannel(env, actor, channelId);
}

/** Adds the actor to a workspace channel. Idempotent. */
export async function joinChannel(env: Env, actor: Actor, id: string): Promise<ChannelDto> {
  const db = createDb(env.DB);
  const channel = await loadChannelRow(db, id);
  if (channel.kind !== 'workspace') throw new AppError('not_found');

  await db
    .insert(channelMembers)
    .values({ channelId: channel.id, userId: actor.id, joinedAt: Date.now() })
    .onConflictDoNothing()
    .run();
  await notifyMembershipChanged(env, channel.id);
  return getChannel(env, actor, channel.id);
}

/** Removes the actor from a workspace channel. `#general` cannot be left. */
export async function leaveChannel(env: Env, actor: Actor, id: string): Promise<void> {
  const db = createDb(env.DB);
  const channel = await loadChannelRow(db, id);
  if (channel.kind !== 'workspace') throw new AppError('not_found');
  if (isProtectedGeneralChannel(channel)) {
    throw new AppError('conflict', 'The general channel cannot be left');
  }
  const member = await membership(db, channel.id, actor.id);
  if (!member) throw new AppError('not_found');

  await db
    .delete(channelMembers)
    .where(and(eq(channelMembers.channelId, channel.id), eq(channelMembers.userId, actor.id)))
    .run();
  await notifyMembershipChanged(env, channel.id, [actor.id]);
}

/**
 * Get-or-create a DM keyed by the sorted user ids. The channel insert and both
 * member inserts share one D1 batch, so simultaneous calls converge on one row.
 */
export async function getOrCreateDm(
  env: Env,
  actor: Actor,
  targetUserId: string,
): Promise<ChannelDto> {
  if (targetUserId === actor.id) {
    throw new AppError('validation_failed', 'You cannot start a DM with yourself', {
      field: 'userId',
    });
  }

  const db = createDb(env.DB);
  const target = await db.select().from(users).where(eq(users.id, targetUserId)).get();
  if (!target || target.status !== 'active') throw new AppError('not_found');

  const [low, high] = [actor.id, target.id].sort();
  const dmKey = `${low}:${high}`;
  const now = Date.now();
  const channelId = ids.ulid();

  await env.DB.batch([
    env.DB.prepare(
      `insert into channels (id, kind, project_id, name, topic, dm_key, created_by, created_at, updated_at)
       values (?, 'dm', null, null, '', ?, ?, ?, ?)
       on conflict(dm_key) do nothing`,
    ).bind(channelId, dmKey, actor.id, now, now),
    env.DB.prepare(
      `insert into channel_members (channel_id, user_id, joined_at)
       select id, ?, ? from channels where dm_key = ?
       on conflict do nothing`,
    ).bind(actor.id, now, dmKey),
    env.DB.prepare(
      `insert into channel_members (channel_id, user_id, joined_at)
       select id, ?, ? from channels where dm_key = ?
       on conflict do nothing`,
    ).bind(target.id, now, dmKey),
  ]);

  const channel = await db.select().from(channels).where(eq(channels.dmKey, dmKey)).get();
  if (!channel) throw new AppError('internal', 'Could not create the DM channel');

  await notifyMembershipChanged(env, channel.id);
  const member = await membership(db, channel.id, actor.id);
  return toDto(
    channel,
    await channelMembersFor(db, channel.id),
    member?.muted === 1,
    await unreadCountsForChannel(env, actor.id, channel.id),
  );
}

interface SideChatParent {
  title: string;
  projectId: string | null;
  visibility: 'private' | 'public';
  createdBy: string;
  deletedAt: number | null;
}

/** Loads a live, readable-at-creation parent for a new side chat. */
async function loadSideChatParent(
  db: Database,
  parentType: CreateSideChatInput['parentType'],
  parentId: string,
): Promise<SideChatParent> {
  if (parentType === 'document') {
    const row = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, parentId), isNull(documents.deletedAt)))
      .get();
    if (!row) throw new AppError('not_found');
    return {
      title: row.name,
      projectId: row.projectId,
      visibility: row.visibility,
      createdBy: row.createdBy,
      deletedAt: row.deletedAt,
    };
  }
  if (parentType === 'task') {
    const row = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, parentId), isNull(tasks.deletedAt)))
      .get();
    if (!row) throw new AppError('not_found');
    return {
      title: row.title,
      projectId: row.projectId,
      visibility: row.visibility,
      createdBy: row.createdBy,
      deletedAt: row.deletedAt,
    };
  }

  const row = await db
    .select()
    .from(milestones)
    .where(and(eq(milestones.id, parentId), isNull(milestones.deletedAt)))
    .get();
  if (!row) throw new AppError('not_found');
  return {
    title: row.title,
    projectId: row.projectId,
    visibility: 'public',
    createdBy: row.createdBy,
    deletedAt: row.deletedAt,
  };
}

async function projectMemberIds(db: Database, projectId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(eq(projectMembers.projectId, projectId));
  return rows.map((row) => row.userId);
}

/**
 * Creates a side chat whose membership mirrors the parent audience: every
 * project member for public project items, the creator alone for personal or
 * private ones.
 */
export async function createSideChat(
  env: Env,
  actor: Actor,
  input: CreateSideChatInput,
): Promise<ChannelDto> {
  const db = createDb(env.DB);
  const parent = await loadSideChatParent(db, input.parentType, input.parentId);
  const access = parent.projectId ? await hasProjectAccess(db, actor, parent.projectId) : false;
  const readable = canRead(
    actor,
    {
      kind:
        input.parentType === 'task'
          ? 'task'
          : input.parentType === 'milestone'
            ? 'milestone'
            : 'document',
      projectId: parent.projectId,
      visibility: parent.visibility,
      createdBy: parent.createdBy,
      deletedAt: parent.deletedAt,
    },
    access,
  );
  if (!readable) throw new AppError('not_found');

  if (parent.projectId) {
    assertProjectWritable(await projectRow(db, parent.projectId));
  }

  const audience = new Set<string>([actor.id]);
  if (parent.projectId && parent.visibility === 'public') {
    for (const userId of await projectMemberIds(db, parent.projectId)) {
      audience.add(userId);
    }
  }

  const now = Date.now();
  const channelId = ids.ulid();
  const name = input.name ?? parent.title.slice(0, 200);

  await db.batch([
    db.insert(channels).values({
      id: channelId,
      kind: 'side',
      projectId: parent.projectId,
      name,
      topic: '',
      parentType: input.parentType,
      parentId: input.parentId,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    }),
    db
      .insert(channelMembers)
      .values([...audience].map((userId) => ({ channelId, userId, joinedAt: now }))),
  ]);

  await notifyMembershipChanged(env, channelId);
  return getChannel(env, actor, channelId);
}

/** Rename, topic, archive or unarchive. DMs and `#general` are never editable. */
export async function updateChannel(
  env: Env,
  actor: Actor,
  id: string,
  input: UpdateChannelInput,
): Promise<ChannelDto> {
  const db = createDb(env.DB);
  const { channel } = await loadVisibleChannel(db, actor, id);
  if (!canManageChannel(actor, channel)) {
    if (channel.kind === 'dm' || isProtectedGeneralChannel(channel)) {
      throw new AppError('conflict', 'This channel cannot be changed');
    }
    throw new AppError('forbidden');
  }
  if (channel.projectId) {
    assertProjectWritable(await projectRow(db, channel.projectId));
  }
  if (input.name !== undefined && (channel.kind === 'workspace' || channel.kind === 'project')) {
    await assertNameAvailable(db, channel.kind, channel.projectId, input.name, channel.id);
  }

  const now = Date.now();
  try {
    await db
      .update(channels)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.topic !== undefined ? { topic: input.topic } : {}),
        ...(input.archived !== undefined
          ? { archivedAt: input.archived ? (channel.archivedAt ?? now) : null }
          : {}),
        updatedAt: now,
      })
      .where(eq(channels.id, channel.id))
      .run();
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('name_taken');
    throw error;
  }
  return getChannel(env, actor, channel.id);
}

/** Soft deletes a channel. DMs and `#general` cannot be deleted. */
export async function deleteChannel(env: Env, actor: Actor, id: string): Promise<void> {
  const db = createDb(env.DB);
  const { channel } = await loadVisibleChannel(db, actor, id);
  if (channel.kind === 'dm' || isProtectedGeneralChannel(channel)) {
    throw new AppError('conflict', 'This channel cannot be deleted');
  }
  if (!canManageChannel(actor, channel)) throw new AppError('forbidden');
  if (channel.projectId) {
    assertProjectWritable(await projectRow(db, channel.projectId));
  }
  const now = Date.now();
  await db
    .update(channels)
    .set({ deletedAt: now, updatedAt: now })
    .where(eq(channels.id, channel.id))
    .run();
}

export interface ProjectMembershipSync {
  channels: number;
  added: number;
  removed: number;
}

/**
 * Recomputes `channel_members` for a project's channels and project-parented
 * side chats from the parent audience. Used after membership changes and by
 * the daily reconcile cron.
 */
export async function syncProjectMembership(
  env: Env,
  projectId: string,
): Promise<ProjectMembershipSync> {
  const db = createDb(env.DB);
  const project = await db
    .select({ status: projects.status })
    .from(projects)
    .where(eq(projects.id, projectId))
    .get();
  if (!project) return { channels: 0, added: 0, removed: 0 };

  const projectMembersSet = new Set(await projectMemberIds(db, projectId));
  const channelRows = await db
    .select()
    .from(channels)
    .where(
      and(
        eq(channels.projectId, projectId),
        inArray(channels.kind, ['project', 'side']),
        isNull(channels.deletedAt),
      ),
    );

  let added = 0;
  let removed = 0;
  for (const channel of channelRows) {
    const desired = await desiredAudience(db, channel, projectMembersSet);
    const currentRows = await db
      .select({ userId: channelMembers.userId })
      .from(channelMembers)
      .where(eq(channelMembers.channelId, channel.id));
    const current = new Set(currentRows.map((row) => row.userId));
    const toAdd = [...desired].filter((userId) => !current.has(userId));
    const toRemove = [...current].filter((userId) => !desired.has(userId));
    if (toAdd.length === 0 && toRemove.length === 0) continue;

    const now = Date.now();
    const statements: BatchItem<'sqlite'>[] = [];
    if (toAdd.length > 0) {
      statements.push(
        db
          .insert(channelMembers)
          .values(toAdd.map((userId) => ({ channelId: channel.id, userId, joinedAt: now })))
          .onConflictDoNothing(),
      );
    }
    if (toRemove.length > 0) {
      statements.push(
        db
          .delete(channelMembers)
          .where(
            and(eq(channelMembers.channelId, channel.id), inArray(channelMembers.userId, toRemove)),
          ),
      );
    }
    await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    added += toAdd.length;
    removed += toRemove.length;
    await notifyMembershipChanged(env, channel.id, toRemove);
  }

  return { channels: channelRows.length, added, removed };
}

/** Audience a project channel or project-parented side chat should have. */
async function desiredAudience(
  db: Database,
  channel: ChannelRow,
  projectMembersSet: Set<string>,
): Promise<Set<string>> {
  if (channel.kind === 'project') return new Set(projectMembersSet);
  if (channel.kind !== 'side' || channel.parentType === null || channel.parentId === null) {
    return new Set(projectMembersSet);
  }

  let desired: Set<string>;
  if (channel.parentType === 'task') {
    const parent = await db
      .select({ visibility: tasks.visibility, createdBy: tasks.createdBy })
      .from(tasks)
      .where(eq(tasks.id, channel.parentId))
      .get();
    if (!parent) return new Set();
    desired =
      parent.visibility === 'private' ? new Set([parent.createdBy]) : new Set(projectMembersSet);
  } else if (channel.parentType === 'milestone') {
    const parent = await db
      .select({ createdBy: milestones.createdBy })
      .from(milestones)
      .where(eq(milestones.id, channel.parentId))
      .get();
    if (!parent) return new Set();
    desired = new Set(projectMembersSet);
  } else {
    // A document side chat mirrors project members.
    desired = new Set(projectMembersSet);
  }

  return desired;
}
