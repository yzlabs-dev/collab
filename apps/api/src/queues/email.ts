import type { BatchItem } from 'drizzle-orm/batch';
import { and, eq, inArray } from 'drizzle-orm';
import type { AppConfig, Env } from '../env';
import { getConfig } from '../env';
import { createDb, type Database } from '../db/client';
import { emailLog, notifications, notificationPreferences, users } from '../db/schema';
import { errorMessage, redactSecrets } from '../lib/email/errors';
import { isEmailPreferenceOn } from '../lib/email/preferences';
import { createEmailProvider } from '../lib/email/provider';
import { renderCriticalDigestEmail } from '../lib/email/templates/criticalDigest';
import { renderInviteEmail } from '../lib/email/templates/invite';
import {
  MAX_DIGEST_ITEMS,
  type CriticalDigestEmailJob,
  type EmailJob,
  type EmailProvider,
  type RenderedEmail,
} from '../lib/email/types';
import type { QueueHandler } from './index';

export const MAX_EMAIL_ATTEMPTS = 3;

export type EmailOutcome = 'sent' | 'retry' | 'failed' | 'ignored';

type EmailRenderer = (job: EmailJob, env: Env, config: AppConfig) => RenderedEmail;

/**
 * Registry of invite-style email templates. Digests are prepared separately
 * because they re-read notification state at send time.
 */
const renderers: Record<string, EmailRenderer> = {
  invite: (job, env, config) => {
    if (job.type !== 'invite') {
      throw new Error('Invalid invite job');
    }
    const appOrigin = config.APP_ORIGIN.replace(/\/$/, '');
    return renderInviteEmail({
      appName: config.APP_NAME,
      inviterName: job.invitedByName,
      inviteLink: `${appOrigin}/invite/${job.token}`,
      expiresAt: job.expiresAt,
    });
  },
};

interface PreparedDigest {
  rendered: RenderedEmail;
  notificationIds: string[];
}

/**
 * Re-reads the digest items immediately before sending (`§6.3`): a
 * notification read, acknowledged, owned by a disabled user, or whose email
 * preference is off is dropped. Returns null when nothing should be sent.
 */
async function prepareCriticalDigest(
  db: Database,
  job: CriticalDigestEmailJob,
  config: AppConfig,
): Promise<PreparedDigest | null> {
  if (job.notificationIds.length === 0) return null;

  const [user] = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.id, job.userId))
    .limit(1);
  if (!user || user.status !== 'active') return null;

  const rows = await db
    .select()
    .from(notifications)
    .where(
      and(eq(notifications.userId, job.userId), inArray(notifications.id, job.notificationIds)),
    );
  const live = rows.filter((row) => row.readAt === null && row.acknowledgedAt === null);
  if (live.length === 0) return null;

  const types = [...new Set(live.map((row) => row.type))];
  const preferenceRows = await db
    .select({ type: notificationPreferences.type, email: notificationPreferences.email })
    .from(notificationPreferences)
    .where(
      and(
        eq(notificationPreferences.userId, job.userId),
        inArray(notificationPreferences.type, types),
      ),
    );
  const preferenceByType = new Map(preferenceRows.map((row) => [row.type, row]));

  const included = live
    .filter((row) => isEmailPreferenceOn(row.type, preferenceByType.get(row.type)))
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    .slice(0, MAX_DIGEST_ITEMS);
  if (included.length === 0) return null;

  return {
    rendered: renderCriticalDigestEmail({
      appName: config.APP_NAME,
      appOrigin: config.APP_ORIGIN,
      items: included.map((row) => ({ title: row.title, body: row.body, url: row.url })),
      overflowCount: job.overflowCount,
    }),
    notificationIds: included.map((row) => row.id),
  };
}

/**
 * Renders, sends and records one email job. Returns the queue decision so the
 * consumer can ack or retry. Provider errors never include the raw token in
 * `email_log.error`.
 */
export async function processEmailJob(
  job: EmailJob,
  env: Env,
  provider: EmailProvider,
  attempts: number,
  now = Date.now(),
): Promise<EmailOutcome> {
  const config = getConfig(env);
  const db = createDb(env.DB);

  const [row] = await db.select().from(emailLog).where(eq(emailLog.id, job.emailLogId)).limit(1);
  if (!row || row.status === 'sent' || row.status === 'failed') {
    return 'ignored';
  }

  let rendered: RenderedEmail;
  let includedIds: string[] = [];

  try {
    if (job.type === 'critical_digest') {
      const prepared = await prepareCriticalDigest(db, job, config);
      if (!prepared) {
        // Everything was read, acknowledged or suppressed while queued.
        await db
          .update(emailLog)
          .set({ status: 'failed', error: 'No unread critical notifications remained' })
          .where(and(eq(emailLog.id, job.emailLogId), eq(emailLog.status, 'queued')))
          .run();
        return 'ignored';
      }
      rendered = prepared.rendered;
      includedIds = prepared.notificationIds;
    } else {
      const render = renderers[job.type];
      if (!render) {
        console.warn(JSON.stringify({ event: 'email_job_unhandled', type: job.type }));
        return 'ignored';
      }
      rendered = render(job, env, config);
    }

    const sent = await provider.send({
      from: `"${config.APP_NAME}" <${config.EMAIL_FROM ?? 'notifications@localhost'}>`,
      to: job.to,
      replyTo: config.EMAIL_REPLY_TO,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });

    const statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] = [
      db
        .update(emailLog)
        .set({
          status: 'sent',
          providerMessageId: sent.providerMessageId,
          error: null,
          ...(job.type === 'critical_digest'
            ? { notificationIds: JSON.stringify(includedIds) }
            : {}),
        })
        .where(eq(emailLog.id, job.emailLogId)),
    ];
    if (includedIds.length > 0) {
      statements.push(
        db
          .update(notifications)
          .set({ emailSentAt: now })
          .where(inArray(notifications.id, includedIds)),
      );
    }
    await db.batch(statements);
    return 'sent';
  } catch (error) {
    const secret = job.type === 'invite' ? job.token : undefined;
    const message = redactSecrets(errorMessage(error), [secret]);
    const terminal = attempts >= MAX_EMAIL_ATTEMPTS;
    await db
      .update(emailLog)
      .set({ status: terminal ? 'failed' : 'queued', error: message })
      .where(eq(emailLog.id, job.emailLogId))
      .run();
    return terminal ? 'failed' : 'retry';
  }
}

function isEmailJob(body: unknown): body is EmailJob {
  if (typeof body !== 'object' || body === null) {
    return false;
  }
  const candidate = body as { type?: unknown; emailLogId?: unknown };
  return typeof candidate.type === 'string' && typeof candidate.emailLogId === 'string';
}

/** Q_EMAIL consumer: each message independently acked, retried or failed. */
export const emailQueueHandler: QueueHandler = async (batch, env) => {
  const provider = createEmailProvider(env, getConfig(env));

  for (const message of batch.messages) {
    if (!isEmailJob(message.body)) {
      console.warn(JSON.stringify({ event: 'email_job_invalid' }));
      message.ack();
      continue;
    }

    try {
      const outcome = await processEmailJob(message.body, env, provider, message.attempts);
      if (outcome === 'retry') {
        message.retry({ delaySeconds: 30 });
      } else {
        message.ack();
      }
    } catch {
      if (message.attempts >= MAX_EMAIL_ATTEMPTS) {
        message.ack();
      } else {
        message.retry({ delaySeconds: 30 });
      }
    }
  }
};
