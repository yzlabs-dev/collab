import { createIdGenerator } from '@collab/shared';
import { eq } from 'drizzle-orm';
import { createDb } from '../../db/client';
import { emailLog } from '../../db/schema';
import type { Env } from '../../env';
import { errorMessage, redactSecrets } from './errors';
import type { EmailJob, EmailJobInput } from './types';

const ids = createIdGenerator();

/**
 * Writes a `queued` email_log row, then enqueues the job on Q_EMAIL. The raw
 * invite token travels only inside the queue message; it is never persisted or
 * logged. Returns the email_log id.
 */
export async function enqueueEmail(
  env: Env,
  job: EmailJobInput,
  now = Date.now(),
): Promise<string> {
  const db = createDb(env.DB);
  const emailLogId = ids.ulid();
  const toEmail = job.to;
  const userId = job.type === 'critical_digest' ? job.userId : null;
  const notificationIds =
    job.type === 'critical_digest' ? JSON.stringify(job.notificationIds) : null;

  await db
    .insert(emailLog)
    .values({
      id: emailLogId,
      userId,
      toEmail,
      template: job.type,
      notificationIds,
      status: 'queued',
      createdAt: now,
    })
    .run();

  try {
    await env.Q_EMAIL.send({ ...job, emailLogId } satisfies EmailJob);
  } catch (error) {
    const message = redactSecrets(errorMessage(error), job.type === 'invite' ? [job.token] : []);
    await db
      .update(emailLog)
      .set({ status: 'failed', error: message })
      .where(eq(emailLog.id, emailLogId))
      .run();
    throw error;
  }

  return emailLogId;
}
