import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from '../../src/db/client';
import { emailLog } from '../../src/db/schema';
import { getConfig, type Env } from '../../src/env';
import { enqueueEmail } from '../../src/lib/email/enqueue';
import {
  ConsoleEmailProvider,
  FakeEmailProvider,
  ResendEmailProvider,
  createEmailProvider,
} from '../../src/lib/email/provider';
import type { EmailJob } from '../../src/lib/email/types';
import { MAX_EMAIL_ATTEMPTS, processEmailJob } from '../../src/queues/email';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const TOKEN = 'raw-token-abc';
const now = Date.UTC(2026, 0, 1);

function makeEnv(overrides: Partial<Env> = {}): Env {
  const queued: unknown[] = [];
  const queue = {
    send: async (body: unknown) => {
      queued.push(body);
    },
    sendBatch: async () => {},
  } as unknown as Queue;
  return { ...bindings, Q_EMAIL: queue, ...overrides };
}

async function enqueue(testEnv: Env) {
  const send = testEnv.Q_EMAIL as unknown as { send: (body: unknown) => Promise<void> };
  const queued: EmailJob[] = [];
  send.send = async (body: unknown) => {
    queued.push(body as EmailJob);
  };

  const logId = await enqueueEmail(
    testEnv,
    {
      type: 'invite',
      inviteId: '01INVITE000000000000000001',
      to: 'invitee@example.com',
      token: TOKEN,
      invitedByName: 'Ada Admin',
      expiresAt: now + 7 * 24 * 60 * 60 * 1000,
    },
    now,
  );
  return { logId, job: queued[0]! };
}

async function logRow(id: string) {
  const [row] = await db.select().from(emailLog).where(eq(emailLog.id, id));
  return row;
}

const baseOverrides: Partial<Env> = {
  APP_ORIGIN: 'https://collab.example',
  APP_NAME: 'collab',
  EMAIL_FROM: 'notifications@example.com',
  EMAIL_REPLY_TO: 'admin@example.com',
  RESEND_API_KEY: undefined,
};

describe('email queue consumer', () => {
  it('sends an invite and records success without the raw token', async () => {
    const testEnv = makeEnv(baseOverrides);
    const { logId, job } = await enqueue(testEnv);
    expect(job.emailLogId).toBe(logId);

    const provider = new FakeEmailProvider();
    expect(await processEmailJob(job, testEnv, provider, 1)).toBe('sent');

    const message = provider.messages[0]!;
    expect(message.from).toBe('"collab" <notifications@example.com>');
    expect(message.replyTo).toBe('admin@example.com');
    expect(message.to).toBe('invitee@example.com');
    expect(message.subject).toContain('collab');
    expect(message.text).toContain(`https://collab.example/invite/${TOKEN}`);
    expect(message.html).toContain(`https://collab.example/invite/${TOKEN}`);

    const row = await logRow(logId);
    expect(row).toMatchObject({ status: 'sent', template: 'invite', providerMessageId: 'fake_1' });
    expect(JSON.stringify(row)).not.toContain(TOKEN);
  });

  it('retries a transient provider failure then succeeds', async () => {
    const testEnv = makeEnv(baseOverrides);
    const { logId, job } = await enqueue(testEnv);
    const provider = new FakeEmailProvider();
    provider.failNext(new Error('temporary outage'));

    expect(await processEmailJob(job, testEnv, provider, 1)).toBe('retry');
    let row = await logRow(logId);
    expect(row?.status).toBe('queued');
    expect(row?.error).toContain('temporary outage');

    expect(await processEmailJob(job, testEnv, provider, 2)).toBe('sent');
    row = await logRow(logId);
    expect(row).toMatchObject({ status: 'sent', error: null });
  });

  it('marks failed after the last attempt without leaking the token', async () => {
    const testEnv = makeEnv(baseOverrides);
    const { logId, job } = await enqueue(testEnv);
    const provider = new FakeEmailProvider();

    for (let attempt = 1; attempt <= MAX_EMAIL_ATTEMPTS; attempt += 1) {
      provider.failNext(new Error(`provider rejected request for ${TOKEN}`));
      const outcome = await processEmailJob(job, testEnv, provider, attempt);
      expect(outcome).toBe(attempt === MAX_EMAIL_ATTEMPTS ? 'failed' : 'retry');
    }

    const row = await logRow(logId);
    expect(row?.status).toBe('failed');
    expect(row?.error).toContain('[redacted]');
    expect(row?.error).not.toContain(TOKEN);
    expect(JSON.stringify(row)).not.toContain(TOKEN);
  });

  it('does not send twice for an already sent job', async () => {
    const testEnv = makeEnv(baseOverrides);
    const { job } = await enqueue(testEnv);
    const provider = new FakeEmailProvider();

    expect(await processEmailJob(job, testEnv, provider, 1)).toBe('sent');
    expect(await processEmailJob(job, testEnv, provider, 2)).toBe('ignored');
    expect(provider.messages).toHaveLength(1);
  });

  it('ignores a digest job whose email_log row is missing', async () => {
    const testEnv = makeEnv(baseOverrides);
    const provider = new FakeEmailProvider();
    expect(
      await processEmailJob(
        {
          type: 'critical_digest',
          emailLogId: 'missing',
          userId: 'user',
          to: 'user@example.com',
          notificationIds: [],
          overflowCount: 0,
        },
        testEnv,
        provider,
        1,
      ),
    ).toBe('ignored');
    expect(provider.messages).toHaveLength(0);
  });

  it('chooses the provider in one factory', () => {
    const config = getConfig({ ...bindings, ENVIRONMENT: 'development' });
    expect(createEmailProvider({ ...bindings, RESEND_API_KEY: undefined }, config)).toBeInstanceOf(
      ConsoleEmailProvider,
    );
    expect(createEmailProvider({ ...bindings, RESEND_API_KEY: 're_test' }, config)).toBeInstanceOf(
      ResendEmailProvider,
    );

    const production = getConfig({ ...bindings, ENVIRONMENT: 'production' });
    expect(() =>
      createEmailProvider({ ...bindings, RESEND_API_KEY: undefined }, production),
    ).toThrow(/RESEND_API_KEY/);
  });
});
