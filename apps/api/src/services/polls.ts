import type { PollDto, PollOptionDto, UserSummaryDto } from '@collab/shared';
import { AppError } from '@collab/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import {
  channelMembers,
  messages,
  pollOptions,
  pollVotes,
  polls,
  users,
  type PollRow,
} from '../db/schema';
import { channelStub, unwrapChannelResult } from '../do/proxy';
import type { Env } from '../env';
import type { Actor } from '../policy';

interface VoterRow {
  pollId: string;
  optionId: string;
  userId: string;
  name: string;
  avatarUrl: string | null;
}

function isClosed(poll: PollRow, now: number): boolean {
  return poll.closedAt !== null || (poll.closesAt !== null && poll.closesAt <= now);
}

/**
 * Hydrates polls for a page of messages. Voters are joined through
 * `channel_members`, so the visible list only contains people who can still
 * read the channel. `viewerId = null` leaves `myVotes` empty (broadcasts).
 */
export async function loadPollsForMessages(
  db: Database,
  messageIds: string[],
  viewerId: string | null,
): Promise<Map<string, PollDto>> {
  const result = new Map<string, PollDto>();
  if (messageIds.length === 0) return result;

  const pollRows = await db
    .select()
    .from(polls)
    .where(inArray(polls.messageId, messageIds))
    .orderBy(asc(polls.id));
  if (pollRows.length === 0) return result;

  const pollIds = pollRows.map((poll) => poll.id);
  const [optionRows, voterRows] = await Promise.all([
    db
      .select()
      .from(pollOptions)
      .where(inArray(pollOptions.pollId, pollIds))
      .orderBy(asc(pollOptions.position)),
    db
      .select({
        pollId: pollVotes.pollId,
        optionId: pollVotes.optionId,
        userId: pollVotes.userId,
        name: users.name,
        avatarUrl: users.avatarUrl,
      })
      .from(pollVotes)
      .innerJoin(users, eq(users.id, pollVotes.userId))
      .innerJoin(polls, eq(polls.id, pollVotes.pollId))
      .innerJoin(messages, eq(messages.id, polls.messageId))
      .innerJoin(
        channelMembers,
        and(
          eq(channelMembers.channelId, messages.channelId),
          eq(channelMembers.userId, pollVotes.userId),
        ),
      )
      .where(inArray(pollVotes.pollId, pollIds))
      .orderBy(asc(pollVotes.createdAt)),
  ]);

  const votersByOption = new Map<string, UserSummaryDto[]>();
  for (const row of voterRows as VoterRow[]) {
    const list = votersByOption.get(row.optionId) ?? [];
    list.push({ id: row.userId, name: row.name, avatarUrl: row.avatarUrl });
    votersByOption.set(row.optionId, list);
  }

  const optionsByPoll = new Map<string, PollOptionDto[]>();
  for (const option of optionRows) {
    const list = optionsByPoll.get(option.pollId) ?? [];
    const voters = votersByOption.get(option.id) ?? [];
    list.push({
      id: option.id,
      label: option.label,
      position: option.position,
      count: voters.length,
      voters,
    });
    optionsByPoll.set(option.pollId, list);
  }

  const now = Date.now();
  for (const poll of pollRows) {
    const options = optionsByPoll.get(poll.id) ?? [];
    result.set(poll.messageId, {
      id: poll.id,
      messageId: poll.messageId,
      question: poll.question,
      multiChoice: poll.multiChoice,
      closesAt: poll.closesAt,
      closedAt: poll.closedAt,
      closed: isClosed(poll, now),
      createdBy: poll.createdBy,
      options,
      myVotes:
        viewerId === null
          ? []
          : options
              .filter((option) => option.voters.some((voter) => voter.id === viewerId))
              .map((option) => option.id),
    });
  }
  return result;
}

/** Loads one poll DTO, viewer-scoped when `viewerId` is given. */
export async function loadPoll(
  db: Database,
  messageId: string,
  viewerId: string | null,
): Promise<PollDto | null> {
  return (await loadPollsForMessages(db, [messageId], viewerId)).get(messageId) ?? null;
}

async function pollChannelId(db: Database, pollId: string): Promise<string> {
  const row = await db
    .select({ channelId: messages.channelId, deletedAt: messages.deletedAt })
    .from(polls)
    .innerJoin(messages, eq(messages.id, polls.messageId))
    .where(eq(polls.id, pollId))
    .get();
  if (!row || row.deletedAt !== null) throw new AppError('not_found');
  return row.channelId;
}

/** `POST /polls/:id/votes` and the `poll.vote` frame. */
export async function voteOnPoll(
  env: Env,
  actor: Actor,
  pollId: string,
  optionIds: string[],
): Promise<PollDto> {
  const channelId = await pollChannelId(createDb(env.DB), pollId);
  return unwrapChannelResult(
    await channelStub(env, channelId).castVote(actor.id, { pollId, optionIds }),
  );
}

/** `DELETE /polls/:id/votes`. */
export async function clearVotes(env: Env, actor: Actor, pollId: string): Promise<PollDto> {
  return voteOnPoll(env, actor, pollId, []);
}

/** `POST /polls/:id/close`; the creator or an admin may close a poll. */
export async function closePoll(env: Env, actor: Actor, pollId: string): Promise<PollDto> {
  const channelId = await pollChannelId(createDb(env.DB), pollId);
  return unwrapChannelResult(
    await channelStub(env, channelId).closePoll(actor.id, actor.role, pollId),
  );
}
