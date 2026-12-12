import { createIdGenerator, type NotificationType } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { escalateCriticalNotifications } from '../../src/cron/escalation';
import { createDb } from '../../src/db/client';
import {
  channelMembers,
  channels,
  emailLog,
  messages,
  notifications,
  notificationPreferences,
  reminders,
} from '../../src/db/schema';
import type { Env } from '../../src/env';
import { enqueueEmail } from '../../src/lib/email/enqueue';
import { FakeEmailProvider } from '../../src/lib/email/provider';
import type { CriticalDigestEmailJob, EmailJob } from '../../src/lib/email/types';
import { MAX_EMAIL_ATTEMPTS, processEmailJob } from '../../src/queues/email';
import { onChannelRead } from '../../src/services/notifications/onChannelRead';
import {
  processNotificationEvent,
  type NotificationActivityEvent,
} from '../../src/services/notifications';
import { makeUser, type MakeUserOptions } from '../factories/users';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const ids = createIdGenerator();

const MINUTE = 60 * 1000;
const NOW = Date.UTC(2026, 11, 13, 12, 0, 0);
const DUE = NOW + 10 * MINUTE;

let run = 0;

async function user(options: MakeUserOptions = {}) {
  run += 1;
  return makeUser(db, {
    email: `digest-${run}@example.com`,
    name: `Digest User ${run}`,
    ...options,
  });
}

interface SeedOptions {
  type?: NotificationType;
  title?: string;
  body?: string;
  url?: string;
  entityType?: string;
  entityId?: string;
  createdAt?: number;
  escalationDueAt?: number | null;
  readAt?: number | null;
  acknowledgedAt?: number | null;
  critical?: boolean;
}

async function seedNotification(userId: string, options: SeedOptions = {}): Promise<string> {
  run += 1;
  const id = ids.ulid();
  await db.insert(notifications).values({
    id,
    userId,
    type: options.type ?? 'mention',
    critical: options.critical ?? true,
    projectId: null,
    entityType: options.entityType ?? 'message',
    entityId: options.entityId ?? ids.ulid(),
    actorId: null,
    title: options.title ?? `Important ${run}`,
    body: options.body ?? 'Something needs your attention',
    url: options.url ?? `/chat/channel-${run}?around=${id}`,
    dedupeKey: null,
    createdAt: options.createdAt ?? NOW,
    readAt: options.readAt ?? null,
    acknowledgedAt: options.acknowledgedAt ?? null,
    escalationDueAt: options.escalationDueAt === undefined ? DUE : options.escalationDueAt,
  });
  return id;
}

interface QueueCapture {
  env: Env;
  jobs: EmailJob[];
}

/** Captures Q_EMAIL jobs while keeping the seeded test bindings. */
function makeEnv(overrides: Partial<Env> = {}): QueueCapture {
  const jobs: EmailJob[] = [];
  const queue = {
    send: async (body: unknown) => {
      jobs.push(body as EmailJob);
    },
    sendBatch: async () => {},
  } as unknown as Queue;
  return {
    jobs,
    env: {
      ...bindings,
      APP_ORIGIN: 'https://collab.example',
      APP_NAME: 'collab',
      EMAIL_FROM: 'notifications@example.com',
      EMAIL_REPLY_TO: 'admin@example.com',
      Q_EMAIL: queue,
      ...overrides,
    },
  };
}

/** Asserts the captured job at `index` is a critical digest. */
function digestAt(jobs: EmailJob[], index = 0): CriticalDigestEmailJob {
  const job = jobs[index];
  if (!job || job.type !== 'critical_digest') {
    throw new Error(`Expected a critical_digest job at index ${index}`);
  }
  return job;
}

async function notificationRow(id: string) {
  const [row] = await db.select().from(notifications).where(eq(notifications.id, id)).limit(1);
  return row;
}

async function logRow(id: string) {
  const [row] = await db.select().from(emailLog).where(eq(emailLog.id, id)).limit(1);
  return row;
}

async function setEmailPreference(
  userId: string,
  type: NotificationType,
  email: boolean,
): Promise<void> {
  await db
    .insert(notificationPreferences)
    .values({ userId, type, inApp: true, push: true, email })
    .onConflictDoUpdate({
      target: [notificationPreferences.userId, notificationPreferences.type],
      set: { email },
    });
}

describe('critical escalation sweep', () => {
  it('enqueues one digest for three unread critical notifications and sends one email', async () => {
    const recipient = await user();
    const seeded = await Promise.all([
      seedNotification(recipient.id, { title: 'Ada mentioned you', url: '/chat/c1?around=m1' }),
      seedNotification(recipient.id, { title: 'Event reminder', url: '/calendar?event=e1' }),
      seedNotification(recipient.id, { title: 'Reminder', url: '/me/reminders' }),
    ]);
    const { env: testEnv, jobs } = makeEnv();

    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(1);
    expect(jobs).toHaveLength(1);
    const job = digestAt(jobs);
    expect(job).toMatchObject({
      type: 'critical_digest',
      userId: recipient.id,
      to: recipient.email,
      overflowCount: 0,
    });
    expect(new Set(job.notificationIds)).toEqual(new Set(seeded));

    const provider = new FakeEmailProvider();
    expect(await processEmailJob(job, testEnv, provider, 1, DUE)).toBe('sent');

    expect(provider.messages).toHaveLength(1);
    const message = provider.messages[0]!;
    expect(message.subject).toBe('[collab] 3 important notifications waiting');
    expect(message.from).toBe('"collab" <notifications@example.com>');
    expect(message.replyTo).toBe('admin@example.com');
    expect(message.text).toContain('https://collab.example/chat/c1?around=m1');
    expect(message.text).toContain('https://collab.example/calendar?event=e1');
    expect(message.text).toContain('https://collab.example/me/reminders');
    expect(message.text).toContain('https://collab.example/settings/notifications');
    expect(message.html).toContain('https://collab.example/chat/c1?around=m1');
    expect(message.html).toContain('https://collab.example/settings/notifications');
    expect(message.html).not.toContain('<img');
    expect(message.html).not.toContain('http://');

    for (const id of seeded) {
      expect((await notificationRow(id))?.emailSentAt).toBe(DUE);
    }
    const log = await logRow(job.emailLogId);
    expect(log).toMatchObject({
      status: 'sent',
      template: 'critical_digest',
      userId: recipient.id,
      toEmail: recipient.email,
      providerMessageId: 'fake_1',
    });
    expect(JSON.parse(log?.notificationIds ?? '[]')).toEqual(job.notificationIds);
  });

  it('uses the single-item subject form', async () => {
    const recipient = await user();
    await seedNotification(recipient.id, { title: 'Ada mentioned you' });
    const { env: testEnv, jobs } = makeEnv();

    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(1);
    const provider = new FakeEmailProvider();
    expect(await processEmailJob(digestAt(jobs), testEnv, provider, 1, DUE)).toBe('sent');
    expect(provider.messages[0]?.subject).toBe('[collab] Ada mentioned you');
  });

  it('does not email a notification read at minute 9', async () => {
    const recipient = await user();
    const id = await seedNotification(recipient.id);
    const { env: testEnv, jobs } = makeEnv();

    // Nine minutes in: not due yet.
    expect(await escalateCriticalNotifications(testEnv, DUE - MINUTE)).toBe(0);
    // The user reads it just before the deadline.
    await db
      .update(notifications)
      .set({ readAt: DUE - MINUTE })
      .where(eq(notifications.id, id));
    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(0);
    expect(jobs).toHaveLength(0);
  });

  it('clears escalation when a channel is read past a mention', async () => {
    const recipient = await user();
    const author = await user();
    const channelId = ids.ulid();
    await db.insert(channels).values({
      id: channelId,
      kind: 'dm',
      dmKey: `dm-${channelId}`,
      createdBy: author.id,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await db.insert(channelMembers).values([
      { channelId, userId: recipient.id, joinedAt: NOW },
      { channelId, userId: author.id, joinedAt: NOW },
    ]);
    const messageId = ids.ulid();
    await db.insert(messages).values({
      id: messageId,
      channelId,
      authorId: author.id,
      kind: 'user',
      body: 'Please take a look',
      createdAt: NOW,
    });
    await seedNotification(recipient.id, {
      type: 'mention',
      url: `/chat/${channelId}?around=${messageId}`,
      entityType: 'message',
      entityId: messageId,
    });
    const { env: testEnv, jobs } = makeEnv();

    const changed = await onChannelRead(testEnv, recipient.id, channelId, messageId, NOW + MINUTE);
    expect(changed).toHaveLength(1);
    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(0);
    expect(jobs).toHaveLength(0);
  });

  it('skips acknowledged notifications and disabled users', async () => {
    const acknowledgedUser = await user();
    await seedNotification(acknowledgedUser.id, { acknowledgedAt: NOW });
    const disabledUser = await user({ status: 'disabled' });
    await seedNotification(disabledUser.id);
    const { env: testEnv, jobs } = makeEnv();

    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(0);
    expect(jobs).toHaveLength(0);
  });

  it('suppresses the digest when the email preference was turned off before the sweep', async () => {
    const recipient = await user();
    await setEmailPreference(recipient.id, 'mention', false);
    await seedNotification(recipient.id, { type: 'mention' });
    const { env: testEnv, jobs } = makeEnv();

    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(0);
    expect(jobs).toHaveLength(0);
  });

  it('caps the digest at ten items and mentions the overflow once', async () => {
    const recipient = await user();
    const seeded: string[] = [];
    for (let index = 0; index < 12; index += 1) {
      seeded.push(await seedNotification(recipient.id, { title: `Item ${index + 1}` }));
    }
    const { env: testEnv, jobs } = makeEnv();

    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(1);
    const job = digestAt(jobs);
    expect(job.notificationIds).toHaveLength(10);
    expect(job.overflowCount).toBe(2);

    const provider = new FakeEmailProvider();
    expect(await processEmailJob(job, testEnv, provider, 1, DUE)).toBe('sent');
    const message = provider.messages[0]!;
    expect(message.subject).toBe('[collab] 12 important notifications waiting');
    expect(message.text).toContain('And 2 more notifications waiting');

    for (const id of seeded) {
      expect((await notificationRow(id))?.emailSentAt).toBe(DUE);
    }
    // A second sweep cannot create a follow-up digest for the overflow.
    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(0);
    expect(jobs).toHaveLength(1);
  });

  it('sends nothing when every notification was read before the job ran', async () => {
    const recipient = await user();
    const id = await seedNotification(recipient.id);
    const { env: testEnv, jobs } = makeEnv();
    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(1);

    await db
      .update(notifications)
      .set({ readAt: DUE + MINUTE })
      .where(eq(notifications.id, id));

    const provider = new FakeEmailProvider();
    expect(await processEmailJob(digestAt(jobs), testEnv, provider, 1, DUE)).toBe('ignored');
    expect(provider.messages).toHaveLength(0);
    const log = await logRow(digestAt(jobs).emailLogId);
    expect(log?.status).toBe('failed');
    expect(log?.error).toContain('unread');
  });

  it('drops notifications read between the sweep and the send', async () => {
    const recipient = await user();
    const first = await seedNotification(recipient.id, { title: 'Read in between' });
    const second = await seedNotification(recipient.id, { title: 'Still waiting' });
    const { env: testEnv, jobs } = makeEnv();
    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(1);

    await db.update(notifications).set({ readAt: DUE }).where(eq(notifications.id, first));

    const provider = new FakeEmailProvider();
    expect(await processEmailJob(digestAt(jobs), testEnv, provider, 1, DUE)).toBe('sent');
    const message = provider.messages[0]!;
    // One item remains, so the single-item subject form applies.
    expect(message.subject).toBe('[collab] Still waiting');
    expect(message.text).toContain('Still waiting');
    expect(message.text).not.toContain('Read in between');

    const log = await logRow(digestAt(jobs).emailLogId);
    expect(JSON.parse(log?.notificationIds ?? '[]')).toEqual([second]);
  });
});

describe('critical digest retry and duplicate safety', () => {
  it('retries a provider failure and then sends exactly one email', async () => {
    const recipient = await user();
    await seedNotification(recipient.id, { title: 'Retry me' });
    const { env: testEnv, jobs } = makeEnv();
    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(1);

    const provider = new FakeEmailProvider();
    provider.failNext(new Error('temporary outage'));
    expect(await processEmailJob(digestAt(jobs), testEnv, provider, 1, DUE)).toBe('retry');
    let log = await logRow(digestAt(jobs).emailLogId);
    expect(log?.status).toBe('queued');
    expect(log?.error).toContain('temporary outage');

    expect(await processEmailJob(digestAt(jobs), testEnv, provider, 2, DUE)).toBe('sent');
    expect(provider.messages).toHaveLength(1);
    log = await logRow(digestAt(jobs).emailLogId);
    expect(log?.status).toBe('sent');
    // The claim survives the failure, so the next sweep adds no duplicate.
    expect(await escalateCriticalNotifications(testEnv, DUE + MINUTE)).toBe(0);
  });

  it('records a terminal failure and never re-sends an accepted digest', async () => {
    const recipient = await user();
    await seedNotification(recipient.id);
    const { env: testEnv, jobs } = makeEnv();
    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(1);

    const provider = new FakeEmailProvider();
    for (let attempt = 1; attempt <= MAX_EMAIL_ATTEMPTS; attempt += 1) {
      provider.failNext(new Error('provider unavailable'));
      const outcome = await processEmailJob(digestAt(jobs), testEnv, provider, attempt, DUE);
      expect(outcome).toBe(attempt === MAX_EMAIL_ATTEMPTS ? 'failed' : 'retry');
    }
    expect(await logRow(digestAt(jobs).emailLogId)).toMatchObject({
      status: 'failed',
      error: 'provider unavailable',
    });

    // A redelivered message is ignored once the log is terminal.
    expect(await processEmailJob(digestAt(jobs), testEnv, provider, 3, DUE)).toBe('ignored');
    expect(provider.messages).toHaveLength(0);
    expect(await escalateCriticalNotifications(testEnv, DUE + MINUTE)).toBe(0);
  });
});

describe('digest isolation from invite email', () => {
  it('never mixes invite tokens into digest templates or logs', async () => {
    const recipient = await user();
    const token = 'invite-token-9f3c';
    const { env: testEnv, jobs } = makeEnv();

    const inviteLogId = await enqueueEmail(
      testEnv,
      {
        type: 'invite',
        inviteId: ids.ulid(),
        to: 'invitee@example.com',
        token,
        invitedByName: 'Ada Admin',
        expiresAt: NOW + 7 * 24 * 60 * MINUTE,
      },
      NOW,
    );
    await seedNotification(recipient.id, { title: 'Digest only' });
    expect(await escalateCriticalNotifications(testEnv, DUE)).toBe(1);
    expect(jobs).toHaveLength(2);
    const inviteJob = jobs[0]!;
    const digestJob = digestAt(jobs, 1);
    expect(inviteJob.type).toBe('invite');
    expect(inviteJob.emailLogId).toBe(inviteLogId);

    const provider = new FakeEmailProvider();
    expect(await processEmailJob(inviteJob, testEnv, provider, 1, NOW)).toBe('sent');
    expect(await processEmailJob(digestJob, testEnv, provider, 1, DUE)).toBe('sent');

    const inviteMessage = provider.messages[0]!;
    const digestMessage = provider.messages[1]!;
    expect(inviteMessage.text).toContain(token);
    expect(JSON.stringify(digestMessage)).not.toContain(token);
    expect(JSON.stringify(await logRow(digestJob.emailLogId))).not.toContain(token);
    expect((await logRow(inviteLogId))?.template).toBe('invite');
    expect((await logRow(digestJob.emailLogId))?.template).toBe('critical_digest');
  });
});

describe('escalation timing', () => {
  it('applies ESCALATION_DELAY_MINUTES when the notification is created', async () => {
    const recipient = await user();
    const reminderId = ids.ulid();
    await db.insert(reminders).values({
      id: reminderId,
      userId: recipient.id,
      text: 'Check the deploy',
      remindAt: NOW,
      status: 'sent',
      sourceChannelId: null,
      sourceMessageId: null,
      createdAt: NOW,
      sentAt: NOW,
      acknowledgedAt: null,
    });
    const event: NotificationActivityEvent = {
      id: ids.ulid(),
      type: 'reminder.due',
      actorId: null,
      projectId: null,
      entityType: 'reminder',
      entityId: reminderId,
      audience: 'user',
      audienceUserId: recipient.id,
      payload: {},
      createdAt: NOW,
    };

    await processNotificationEvent({ ...bindings, ESCALATION_DELAY_MINUTES: '2' }, event, {
      now: () => NOW,
      notify: async () => {},
      push: async () => {},
    });

    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, recipient.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.critical).toBe(true);
    expect(rows[0]?.escalationDueAt).toBe(NOW + 2 * MINUTE);
  });
});
