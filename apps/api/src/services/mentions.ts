import {
  AppError,
  ALL_MENTION_ID,
  MENTION_ITEM_TYPES,
  MENTION_SEARCH_TYPES,
  mentionKey,
  mentionTokenStrings,
  parseMentionTokens,
  invalidMentionTokens,
  type MentionCandidateDto,
  type MentionItemType,
  type MentionResolvedDto,
  type MentionSearchQuery,
  type MentionSearchResponse,
  type MentionToken,
  type MentionValidationContext,
  type MentionTargetFacts,
} from '@collab/shared';
import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb, type Database } from '../db/client';
import {
  channelMembers,
  channels,
  documents,
  messageMentions,
  milestones,
  notes,
  projectMembers,
  tasks,
  users,
  type ChannelRow,
} from '../db/schema';
import type { Env } from '../env';
import { canRead, isAdmin, type Actor } from '../policy';
import { emitActivity, type PreparedActivity } from './activity';

/**
 * Mention validation, persistence helpers, resolution and autocomplete.
 *
 * The rules table lives in `@collab/shared`; this module only loads the facts
 * it needs from D1 and applies the destination-specific visibility rules from
 * `docs/REALTIME_CHAT.md` §6.
 */

const ITEM_COLUMNS = {
  task: { table: tasks, title: tasks.title, visibility: tasks.visibility },
  milestone: { table: milestones, title: milestones.title, visibility: null },
  document: { table: documents, title: documents.name, visibility: documents.visibility },
  note: { table: notes, title: notes.title, visibility: notes.visibility },
} as const;

type MentionScope = {
  surface: MentionValidationContext['surface'];
  projectId: string | null;
  parentType: 'task' | 'milestone' | 'document' | null;
  parentId: string | null;
};

interface ItemFacts {
  id: string;
  title: string;
  projectId: string | null;
  visibility: 'public' | 'private';
  createdBy: string;
  deletedAt: number | null;
  type: MentionItemType;
}

interface ItemRowShape {
  id: string;
  title: string;
  projectId: string | null;
  visibility?: 'public' | 'private';
  createdBy: string;
  deletedAt: number | null;
}

function scopeForChannel(channel: ChannelRow): MentionScope {
  if (channel.kind === 'project') {
    return {
      surface: 'project_channel',
      projectId: channel.projectId,
      parentType: null,
      parentId: null,
    };
  }
  if (channel.kind === 'side') {
    return {
      surface: 'side_channel',
      projectId: channel.projectId,
      parentType: channel.parentType,
      parentId: channel.parentId,
    };
  }
  return {
    surface: channel.kind === 'dm' ? 'dm' : 'workspace_channel',
    projectId: channel.projectId,
    parentType: null,
    parentId: null,
  };
}

async function loadChannel(db: Database, actor: Actor, channelId: string): Promise<ChannelRow> {
  const channel = await db
    .select()
    .from(channels)
    .where(and(eq(channels.id, channelId), isNull(channels.deletedAt)))
    .get();
  if (!channel) throw new AppError('not_found');
  const member = await db
    .select({ userId: channelMembers.userId })
    .from(channelMembers)
    .where(and(eq(channelMembers.channelId, channelId), eq(channelMembers.userId, actor.id)))
    .get();
  if (!member) throw new AppError('not_found');
  return channel;
}

async function memberIdsFor(db: Database, channelId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: channelMembers.userId })
    .from(channelMembers)
    .where(eq(channelMembers.channelId, channelId));
  return rows.map((row) => row.userId);
}

async function projectMemberIds(db: Database, projectId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: projectMembers.userId })
    .from(projectMembers)
    .where(eq(projectMembers.projectId, projectId));
  return rows.map((row) => row.userId);
}

async function projectAccessSet(
  db: Database,
  actor: Actor,
  projectIds: string[],
): Promise<Map<string, boolean>> {
  const map = new Map<string, boolean>();
  if (projectIds.length === 0) return map;
  if (isAdmin(actor)) {
    for (const id of projectIds) map.set(id, true);
    return map;
  }
  const rows = await db
    .select({ projectId: projectMembers.projectId })
    .from(projectMembers)
    .where(and(eq(projectMembers.userId, actor.id), inArray(projectMembers.projectId, projectIds)));
  for (const row of rows) map.set(row.projectId, true);
  return map;
}

async function loadItems(
  db: Database,
  type: MentionItemType,
  ids: string[],
): Promise<Map<string, ItemFacts>> {
  if (ids.length === 0) return new Map();
  let rows: ItemRowShape[];
  switch (type) {
    case 'task':
      rows = await db
        .select({
          id: tasks.id,
          title: tasks.title,
          projectId: tasks.projectId,
          visibility: tasks.visibility,
          createdBy: tasks.createdBy,
          deletedAt: tasks.deletedAt,
        })
        .from(tasks)
        .where(inArray(tasks.id, ids));
      break;
    case 'milestone':
      rows = await db
        .select({
          id: milestones.id,
          title: milestones.title,
          projectId: milestones.projectId,
          createdBy: milestones.createdBy,
          deletedAt: milestones.deletedAt,
        })
        .from(milestones)
        .where(inArray(milestones.id, ids));
      break;
    case 'document':
      rows = await db
        .select({
          id: documents.id,
          title: documents.name,
          projectId: documents.projectId,
          visibility: documents.visibility,
          createdBy: documents.createdBy,
          deletedAt: documents.deletedAt,
        })
        .from(documents)
        .where(inArray(documents.id, ids));
      break;
    case 'note':
      rows = await db
        .select({
          id: notes.id,
          title: notes.title,
          projectId: notes.projectId,
          visibility: notes.visibility,
          createdBy: notes.createdBy,
          deletedAt: notes.deletedAt,
        })
        .from(notes)
        .where(inArray(notes.id, ids));
      break;
  }
  const map = new Map<string, ItemFacts>();
  for (const row of rows) {
    map.set(row.id, {
      ...row,
      visibility: type === 'milestone' ? 'public' : (row.visibility ?? 'private'),
      type,
    });
  }
  return map;
}

/** Destination rule: every member can read the item (`REALTIME_CHAT.md` §6). */
function itemReadableByAudience(item: ItemFacts, scope: MentionScope): boolean {
  if (item.deletedAt !== null) return false;
  if (item.type === 'milestone' && item.projectId === null) return false;

  switch (scope.surface) {
    case 'project_channel':
      return (
        item.projectId !== null &&
        item.projectId === scope.projectId &&
        item.visibility === 'public'
      );
    case 'side_channel': {
      const parent =
        scope.parentType === item.type && scope.parentId !== null && scope.parentId === item.id;
      const publicProjectItem =
        scope.projectId !== null &&
        item.projectId === scope.projectId &&
        item.visibility === 'public';
      return parent || publicProjectItem;
    }
    case 'task_comment':
      return (
        item.projectId !== null &&
        item.projectId === scope.projectId &&
        item.visibility === 'public'
      );
    case 'workspace_channel':
    case 'dm':
      return false;
  }
}

function senderReadsItem(item: ItemFacts, actor: Actor, projectAccess: boolean): boolean {
  return canRead(
    actor,
    {
      kind: item.type,
      projectId: item.projectId,
      visibility: item.visibility,
      createdBy: item.createdBy,
      deletedAt: item.deletedAt,
    },
    item.projectId === null ? false : projectAccess,
  );
}

async function buildValidationContext(
  db: Database,
  actor: Actor,
  scope: MentionScope,
  memberIds: string[],
  tokens: MentionToken[],
): Promise<MentionValidationContext> {
  const targets: Record<string, MentionTargetFacts> = {};
  const memberSet = new Set(memberIds);

  const userIds = tokens.filter((token) => token.type === 'user').map((token) => token.id);
  if (userIds.length > 0) {
    const rows = await db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(inArray(users.id, userIds));
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const id of new Set(userIds)) {
      const row = byId.get(id);
      targets[mentionKey('user', id)] = {
        active: row?.status === 'active',
        member: memberSet.has(id),
      };
    }
  }

  const itemsByType = new Map<MentionItemType, string[]>();
  for (const token of tokens) {
    if (!(MENTION_ITEM_TYPES as readonly string[]).includes(token.type)) continue;
    const type = token.type as MentionItemType;
    const ids = itemsByType.get(type) ?? [];
    ids.push(token.id);
    itemsByType.set(type, ids);
  }

  const projectIds = new Set<string>();
  const loaded = new Map<MentionItemType, Map<string, ItemFacts>>();
  for (const [type, ids] of itemsByType) {
    const map = await loadItems(db, type, [...new Set(ids)]);
    loaded.set(type, map);
    for (const item of map.values()) {
      if (item.projectId) projectIds.add(item.projectId);
    }
  }
  const access = await projectAccessSet(db, actor, [...projectIds]);

  for (const [type, map] of loaded) {
    for (const item of map.values()) {
      const key = mentionKey(type, item.id);
      targets[key] = {
        readableByEveryMember:
          itemReadableByAudience(item, scope) &&
          senderReadsItem(
            item,
            actor,
            item.projectId ? (access.get(item.projectId) ?? false) : false,
          ),
      };
    }
  }

  return {
    surface: scope.surface,
    memberCount: memberIds.length,
    targets,
  };
}

function rejectMentions(tokens: MentionToken[]): never {
  throw new AppError('validation_failed', 'One or more mentions are not allowed', {
    mentions: mentionTokenStrings(tokens),
  });
}

async function actorFor(db: Database, actorId: string): Promise<Actor> {
  const row = await db.select({ role: users.role }).from(users).where(eq(users.id, actorId)).get();
  if (!row) throw new AppError('not_found');
  return { id: actorId, role: row.role };
}

export interface ValidatedMentions {
  tokens: MentionToken[];
  memberIds: string[];
}

/** Validates a chat message body for its channel; throws `422` with bad tokens. */
export async function validateMessageMentions(
  db: Database,
  channel: ChannelRow,
  actorId: string,
  body: string,
): Promise<ValidatedMentions> {
  const tokens = parseMentionTokens(body);
  const memberIds = await memberIdsFor(db, channel.id);
  if (tokens.length === 0) return { tokens, memberIds };

  const actor = await actorFor(db, actorId);
  const context = await buildValidationContext(
    db,
    actor,
    scopeForChannel(channel),
    memberIds,
    tokens,
  );
  const invalid = invalidMentionTokens(tokens, context);
  if (invalid.length > 0) rejectMentions(invalid);
  return { tokens, memberIds };
}

/**
 * Task comments reuse the same rules table with a project-comment surface:
 * users must be project members, `@all` is rejected, and only public items in
 * the task's project are valid.
 */
export async function validateCommentMentions(
  db: Database,
  task: { projectId: string | null },
  actor: Actor,
  body: string,
): Promise<string[]> {
  const tokens = parseMentionTokens(body);
  if (tokens.length === 0) return [];
  if (!task.projectId) rejectMentions(tokens);

  const projectId = task.projectId;
  const memberIds = await projectMemberIds(db, projectId);
  const context = await buildValidationContext(
    db,
    actor,
    { surface: 'task_comment', projectId, parentType: null, parentId: null },
    memberIds,
    tokens,
  );
  const invalid = invalidMentionTokens(tokens, context);
  if (invalid.length > 0) rejectMentions(invalid);

  return [...new Set(tokens.filter((token) => token.type === 'user').map((token) => token.id))];
}

/** Insert statements for the parsed tokens of one message. */
export function messageMentionInsertStatements(
  db: Database,
  messageId: string,
  tokens: readonly MentionToken[],
): BatchItem<'sqlite'>[] {
  return tokens.map((token) =>
    db
      .insert(messageMentions)
      .values({
        messageId,
        targetType: token.type,
        targetId: token.type === 'all' ? '' : token.id,
      })
      .onConflictDoNothing(),
  );
}

/** Deletes all persisted mentions for a message (edit replacement). */
export function messageMentionDeleteStatement(
  db: Database,
  messageId: string,
): BatchItem<'sqlite'> {
  return db.delete(messageMentions).where(eq(messageMentions.messageId, messageId));
}

/** Current persisted tokens for a message, used to compute edit deltas. */
export async function loadMessageMentionTokens(
  db: Database,
  messageId: string,
): Promise<MentionToken[]> {
  const rows = await db
    .select({
      targetType: messageMentions.targetType,
      targetId: messageMentions.targetId,
    })
    .from(messageMentions)
    .where(eq(messageMentions.messageId, messageId));
  return rows.map((row) => ({
    type: row.targetType,
    id: row.targetType === 'all' ? ALL_MENTION_ID : row.targetId,
  }));
}

/**
 * `message.mention` recipients. Direct user mentions notify the target; `@all`
 * expands to every other member. On edit only newly added mentions notify:
 * removed mentions never retract earlier events.
 */
export function mentionNotificationRecipients(
  memberIds: readonly string[],
  tokens: readonly MentionToken[],
  actorId: string,
  previousTokens: readonly MentionToken[] = [],
): string[] {
  const previousDirect = new Set(
    previousTokens.filter((token) => token.type === 'user').map((token) => token.id),
  );
  const previousAll = previousTokens.some((token) => token.type === 'all');
  const currentDirect = new Set(
    tokens.filter((token) => token.type === 'user').map((token) => token.id),
  );
  const currentAll = tokens.some((token) => token.type === 'all');

  const recipients = new Set<string>();
  // A previously notified @all already covered every member.
  if (!previousAll) {
    for (const id of currentDirect) {
      if (!previousDirect.has(id)) recipients.add(id);
    }
    if (currentAll) {
      for (const id of memberIds) recipients.add(id);
    }
  }
  recipients.delete(actorId);
  return [...recipients];
}

/** One user-audience activity event per recipient, ready to batch. */
export function prepareMentionActivities(
  env: Env,
  input: { messageId: string; channelId: string; actorId: string; recipients: string[] },
): PreparedActivity[] {
  return input.recipients.map((userId) =>
    emitActivity(env, undefined, {
      type: 'message.mention',
      actorId: input.actorId,
      entityType: 'message',
      entityId: input.messageId,
      audience: 'user',
      audienceUserId: userId,
      payload: { channelId: input.channelId, messageId: input.messageId },
    }),
  );
}

function itemUrl(type: MentionItemType, id: string, projectId: string | null): string {
  switch (type) {
    case 'task':
      return projectId ? `/projects/${projectId}/tasks/${id}` : `/me/tasks/${id}`;
    case 'milestone':
      return `/projects/${projectId ?? ''}/milestones`;
    case 'document':
      return projectId ? `/projects/${projectId}/documents` : '/me/documents';
    case 'note':
      return projectId ? `/projects/${projectId}/notes/${id}` : `/me/notes/${id}`;
  }
}

/** Resolves labels for a batch of tokens, applying the viewer's permissions. */
export async function resolveMentions(
  env: Env,
  actor: Actor,
  items: readonly { type: MentionToken['type']; id: string }[],
): Promise<MentionResolvedDto[]> {
  const db = createDb(env.DB);
  const userIds = [...new Set(items.filter((item) => item.type === 'user').map((item) => item.id))];
  const userMap = new Map<string, string>();
  if (userIds.length > 0) {
    const rows = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, userIds));
    for (const row of rows) userMap.set(row.id, row.name);
  }

  const itemsByType = new Map<MentionItemType, string[]>();
  for (const item of items) {
    if (!(MENTION_ITEM_TYPES as readonly string[]).includes(item.type)) continue;
    const type = item.type as MentionItemType;
    const ids = itemsByType.get(type) ?? [];
    ids.push(item.id);
    itemsByType.set(type, ids);
  }
  const loaded = new Map<MentionItemType, Map<string, ItemFacts>>();
  const projectIds = new Set<string>();
  for (const [type, ids] of itemsByType) {
    const map = await loadItems(db, type, [...new Set(ids)]);
    loaded.set(type, map);
    for (const item of map.values()) {
      if (item.projectId) projectIds.add(item.projectId);
    }
  }
  const access = await projectAccessSet(db, actor, [...projectIds]);

  return items.map((item): MentionResolvedDto => {
    if (item.type === 'all') {
      return { type: 'all', id: ALL_MENTION_ID, label: 'all', accessible: true };
    }
    if (item.type === 'user') {
      const name = userMap.get(item.id);
      return name === undefined
        ? { type: 'user', id: item.id, accessible: false }
        : { type: 'user', id: item.id, label: name, accessible: true };
    }
    const facts = loaded.get(item.type)?.get(item.id);
    if (!facts) return { type: item.type, id: item.id, accessible: false };
    const readable = senderReadsItem(
      facts,
      actor,
      facts.projectId ? (access.get(facts.projectId) ?? false) : false,
    );
    if (!readable) return { type: item.type, id: item.id, accessible: false };
    return {
      type: item.type,
      id: item.id,
      label: facts.title,
      url: itemUrl(item.type, item.id, facts.projectId),
      accessible: true,
    };
  });
}

function matchesQuery(column: SQL | unknown, query: string): SQL {
  return sql`instr(lower(${column}), ${query.toLowerCase()}) > 0`;
}

async function searchUsers(
  db: Database,
  channelId: string,
  q: string,
): Promise<MentionCandidateDto[]> {
  const conditions: SQL[] = [
    eq(users.status, 'active'),
    sql`${users.id} in (select user_id from channel_members where channel_id = ${channelId})`,
  ];
  if (q) conditions.push(matchesQuery(users.name, q));
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(...conditions))
    .orderBy(users.name)
    .limit(10);
  return rows.map((row) => ({ type: 'user', id: row.id, label: row.name }));
}

async function searchItems(
  db: Database,
  type: MentionItemType,
  scope: MentionScope,
  q: string,
): Promise<MentionCandidateDto[]> {
  const { table, title, visibility } = ITEM_COLUMNS[type];
  const publicProjectItem =
    scope.projectId !== null
      ? and(
          eq(table.projectId, scope.projectId),
          visibility ? eq(visibility, 'public') : sql`1 = 1`,
        )
      : undefined;
  const parentItem =
    scope.surface === 'side_channel' && scope.parentType === type && scope.parentId !== null
      ? eq(table.id, scope.parentId)
      : undefined;

  let audience: SQL | undefined;
  if (scope.surface === 'project_channel') audience = publicProjectItem;
  else if (scope.surface === 'side_channel') {
    audience =
      parentItem && publicProjectItem
        ? or(parentItem, publicProjectItem)
        : (parentItem ?? publicProjectItem);
  }
  if (!audience) return [];

  const rows = await db
    .select({
      id: table.id,
      title,
      projectId: table.projectId,
    })
    .from(table)
    .where(and(audience, isNull(table.deletedAt), ...(q ? [matchesQuery(title, q)] : [])))
    .orderBy(title)
    .limit(10);

  return rows.map((row) => ({
    type,
    id: row.id,
    label: row.title,
    url: itemUrl(type, row.id, row.projectId),
  }));
}

/** Autocomplete candidates that the validator would accept for the channel. */
export async function searchMentions(
  env: Env,
  actor: Actor,
  query: MentionSearchQuery,
): Promise<MentionSearchResponse> {
  const db = createDb(env.DB);
  const channel = await loadChannel(db, actor, query.channelId);
  const scope = scopeForChannel(channel);
  const types = query.types ?? [...MENTION_SEARCH_TYPES];
  const includeUsers = types.includes('user');
  const q = query.q.trim();

  const userResults = includeUsers ? await searchUsers(db, channel.id, q) : [];
  const itemResults: MentionCandidateDto[] = [];
  if (q) {
    for (const type of MENTION_ITEM_TYPES) {
      if (!types.includes(type)) continue;
      itemResults.push(...(await searchItems(db, type, scope, q)));
    }
  }
  return { users: userResults, items: itemResults };
}
