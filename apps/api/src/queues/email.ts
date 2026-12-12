import { eq } from 'drizzle-orm';
import type { AppConfig, Env } from '../env';
import { getConfig } from '../env';
import { createDb } from '../db/client';
import { emailLog } from '../db/schema';
import { errorMessage, redactSecrets } from '../lib/email/errors';
import { createEmailProvider } from '../lib/email/provider';
import { renderInviteEmail } from '../lib/email/templates/invite';
import type { EmailJob, EmailProvider, RenderedEmail } from '../lib/email/types';
import type { QueueHandler } from './index';

export const MAX_EMAIL_ATTEMPTS = 3;

export type EmailOutcome = 'sent' | 'retry' | 'failed' | 'ignored';

type EmailRenderer = (job: EmailJob, env: Env, config: AppConfig) => RenderedEmail;

/**
 * Registry of email templates. T062 adds `critical_digest`; every entry renders
 * a subject, plain text and accessible HTML from its job.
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
): Promise<EmailOutcome> {
  const config = getConfig(env);
  const db = createDb(env.DB);

  const [row] = await db.select().from(emailLog).where(eq(emailLog.id, job.emailLogId)).limit(1);
  if (!row || row.status === 'sent' || row.status === 'failed') {
    return 'ignored';
  }

  const render = renderers[job.type];
  if (!render) {
    console.warn(JSON.stringify({ event: 'email_job_unhandled', type: job.type }));
    return 'ignored';
  }

  try {
    const rendered = render(job, env, config);
    const sent = await provider.send({
      from: `"${config.APP_NAME}" <${config.EMAIL_FROM ?? 'notifications@localhost'}>`,
      to: job.to,
      replyTo: config.EMAIL_REPLY_TO,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    });

    await db
      .update(emailLog)
      .set({ status: 'sent', providerMessageId: sent.providerMessageId, error: null })
      .where(eq(emailLog.id, job.emailLogId))
      .run();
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
