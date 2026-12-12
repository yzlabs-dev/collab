import {
  CommandResultSchema,
  MessageDto,
  MessagePage,
  createIdGenerator,
  type CommandResult,
  type PollDto,
} from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { app } from '../src/app';
import { sweepExpiredPolls } from '../src/cron/polls';
import { createDb } from '../src/db/client';
import { polls } from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const bindings = {
  ...(env as unknown as Env),
  RATE_LIMIT_BYPASS: 'false',
  Q_EVENTS: { sendBatch: async () => {} },
} as unknown as Env;
const db = createDb(bindings.DB);
const ids = createIdGenerator();
const origin = 'http://localhost:8787';
const CSRF = { 'x-requested-with': 'collab', origin };
const IdResponse = z.object({ id: z.string() });
const ChannelListResponse = z.array(z.object({ id: z.string(), kind: z.string() }));

interface TestActor {
  id: string;
  role: 'admin' | 'member';
  cookie: string;
}

let run = 0;

async function actor(role: 'admin' | 'member' = 'member'): Promise<TestActor> {
  run += 1;
  const user = await makeUser(db, {
    email: `polls-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, role, cookie: `session=${token}` };
}

async function call(actor: TestActor, path: string, init: RequestInit = {}): Promise<Response> {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...CSRF,
        cookie: actor.cookie,
        ...(init.headers ?? {}),
      },
    }),
    bindings,
    {
      waitUntil: () => {},
      passThroughOnException: () => {},
    } as unknown as ExecutionContext,
  );
}

async function resetRateLimit(userId: string): Promise<void> {
  const windowStart = Math.floor(Date.now() / 10_000) * 10_000;
  await bindings.KV.delete(`rate-limit:messages:user:${userId}:${windowStart}`);
}

async function runCommand(
  author: TestActor,
  channelId: string,
  name: string,
  rawArgs: string,
): Promise<CommandResult> {
  await resetRateLimit(author.id);
  const response = await call(author, `/channels/${channelId}/commands/${name}`, {
    method: 'POST',
    body: JSON.stringify({ rawArgs, clientMsgId: ids.ulid() }),
  });
  expect(response.status).toBe(200);
  return CommandResultSchema.parse(await response.json());
}

async function history(author: TestActor, channelId: string): Promise<MessagePage> {
  const response = await call(author, `/channels/${channelId}/messages?limit=100`);
  expect(response.status).toBe(200);
  return MessagePage.parse(await response.json());
}

async function setup(): Promise<{
  admin: TestActor;
  creator: TestActor;
  other: TestActor;
  outsider: TestActor;
  channelId: string;
}> {
  const admin = await actor('admin');
  const creator = await actor();
  const other = await actor();
  const outsider = await actor();
  run += 1;
  const projectResponse = await call(admin, '/projects', {
    method: 'POST',
    body: JSON.stringify({
      name: `Polls ${Date.now()} ${run}`,
      description: '',
      memberIds: [creator.id, other.id, admin.id],
    }),
  });
  expect(projectResponse.status).toBe(201);
  const project = IdResponse.parse(await projectResponse.json());
  const channels = ChannelListResponse.parse(
    await (await call(creator, `/channels?projectId=${project.id}`)).json(),
  );
  const channel = channels.find((entry) => entry.kind === 'project');
  expect(channel).toBeDefined();
  return { admin, creator, other, outsider, channelId: channel!.id };
}

async function createPoll(
  author: TestActor,
  channelId: string,
  rawArgs: string,
): Promise<{ message: MessageDto; poll: PollDto }> {
  const result = await runCommand(author, channelId, 'poll', rawArgs);
  expect(result.kind).toBe('message');
  if (result.kind !== 'message') throw new Error('expected a poll message');
  const message = MessageDto.parse(result.message);
  expect(message.kind).toBe('poll');
  expect(message.poll).toBeTruthy();
  return { message, poll: message.poll! };
}

async function vote(actorValue: TestActor, pollId: string, optionIds: string[]): Promise<Response> {
  return call(actorValue, `/polls/${pollId}/votes`, {
    method: 'POST',
    body: JSON.stringify({ optionIds }),
  });
}

describe('polls', () => {
  it('creates a poll message and shows live counts and votes per viewer', async () => {
    const { creator, other, channelId } = await setup();
    const { message, poll } = await createPoll(creator, channelId, '"Lunch?" "Pizza" "Sushi"');
    expect(poll.question).toBe('Lunch?');
    expect(poll.options.map((option) => option.label)).toEqual(['Pizza', 'Sushi']);
    expect(poll.options.every((option) => option.count === 0)).toBe(true);

    const response = await vote(creator, poll.id, [poll.options[0]!.id]);
    expect(response.status).toBe(200);
    const updated = (await response.json()) as PollDto;
    expect(updated.myVotes).toEqual([poll.options[0]!.id]);

    const creatorPage = await history(creator, channelId);
    const creatorPoll = creatorPage.items.find((item) => item.id === message.id)?.poll;
    expect(creatorPoll?.options[0]?.count).toBe(1);
    expect(creatorPoll?.options[0]?.voters.map((voter) => voter.id)).toEqual([creator.id]);
    expect(creatorPoll?.myVotes).toEqual([poll.options[0]!.id]);

    const otherPage = await history(other, channelId);
    const otherPoll = otherPage.items.find((item) => item.id === message.id)?.poll;
    expect(otherPoll?.options[0]?.count).toBe(1);
    expect(otherPoll?.myVotes).toEqual([]);
  });

  it('rejects more than one choice in a single-choice poll', async () => {
    const { creator, channelId } = await setup();
    const { poll } = await createPoll(creator, channelId, '"Pick one" "A" "B"');
    const response = await vote(creator, poll.id, [poll.options[0]!.id, poll.options[1]!.id]);
    expect(response.status).toBe(422);
  });

  it('replaces votes and accepts several choices in a multi-choice poll', async () => {
    const { creator, channelId } = await setup();
    const { poll } = await createPoll(creator, channelId, '"Pick" "A" "B" "C" --multi');
    const both = await vote(creator, poll.id, [poll.options[0]!.id, poll.options[2]!.id]);
    expect(both.status).toBe(200);
    expect(((await both.json()) as PollDto).myVotes).toHaveLength(2);

    const one = await vote(creator, poll.id, [poll.options[1]!.id]);
    expect(one.status).toBe(200);
    const updated = (await one.json()) as PollDto;
    expect(updated.myVotes).toEqual([poll.options[1]!.id]);
    expect(updated.options.reduce((sum, option) => sum + option.count, 0)).toBe(1);
  });

  it('never stores two votes for one user under concurrent single-choice requests', async () => {
    const { creator, channelId } = await setup();
    const { poll } = await createPoll(creator, channelId, '"Race" "A" "B"');
    const [first, second] = await Promise.all([
      vote(creator, poll.id, [poll.options[0]!.id]),
      vote(creator, poll.id, [poll.options[1]!.id]),
    ]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    const page = await history(creator, channelId);
    const current = page.items.find((item) => item.poll?.id === poll.id)?.poll;
    expect(current).toBeTruthy();
    const ownVotes = current!.options.filter((option) =>
      option.voters.some((voter) => voter.id === creator.id),
    );
    expect(ownVotes).toHaveLength(1);
    expect(current!.myVotes).toHaveLength(1);
  });

  it('hides polls and voting from non-members', async () => {
    const { creator, outsider, channelId } = await setup();
    const { poll } = await createPoll(creator, channelId, '"Secret?" "A" "B"');

    expect((await vote(outsider, poll.id, [poll.options[0]!.id])).status).toBe(404);
    const page = await call(outsider, `/channels/${channelId}/messages`);
    expect(page.status).toBe(404);
  });

  it('closes by the creator or an admin and rejects votes afterwards', async () => {
    const { admin, creator, other, channelId } = await setup();
    const { poll } = await createPoll(creator, channelId, '"Close me" "A" "B"');

    expect((await call(other, `/polls/${poll.id}/close`, { method: 'POST' })).status).toBe(403);
    const closed = await call(creator, `/polls/${poll.id}/close`, { method: 'POST' });
    expect(closed.status).toBe(200);
    expect(((await closed.json()) as PollDto).closed).toBe(true);
    expect((await vote(other, poll.id, [poll.options[0]!.id])).status).toBe(409);
    // Idempotent close.
    expect((await call(admin, `/polls/${poll.id}/close`, { method: 'POST' })).status).toBe(200);

    const second = await createPoll(creator, channelId, '"Admin close" "A" "B"');
    expect((await call(admin, `/polls/${second.poll.id}/close`, { method: 'POST' })).status).toBe(
      200,
    );
  });

  it('closes expired polls in the cron and rejects late votes', async () => {
    const { creator, channelId } = await setup();
    const { poll } = await createPoll(creator, channelId, '"Timed" "A" "B" --closes 30m');
    const now = Date.now();
    await db
      .update(polls)
      .set({ closesAt: now - 1_000 })
      .where(eq(polls.id, poll.id));

    expect(await sweepExpiredPolls(bindings, now)).toBe(1);
    expect(await sweepExpiredPolls(bindings, now)).toBe(0);
    expect((await vote(creator, poll.id, [poll.options[0]!.id])).status).toBe(409);

    const page = await history(creator, channelId);
    const expired = page.items.find((item) => item.poll?.id === poll.id)?.poll;
    expect(expired?.closed).toBe(true);
    expect(expired?.closedAt).not.toBeNull();
  });
});
