import { and, eq, inArray, isNull, lte } from 'drizzle-orm';
import { createDb } from '../db/client';
import { notifications, notificationPreferences, users } from '../db/schema';
import type { Env } from '../env';
import { enqueueEmail } from '../lib/email/enqueue';
import { isEmailPreferenceOn } from '../lib/email/preferences';
import { MAX_DIGEST_ITEMS } from '../lib/email/types';

interface DueNotification {
  id: string;
  userId: string;
  type: string;
}

/**
 * Per-minute critical escalation sweep (`NOTIFICATIONS_AND_EVENTS.md` §6.3).
 *
 * Race safety: eligible rows are claimed atomically with
 * `UPDATE ... SET email_sent_at = now ... RETURNING id` before the queue
 * message is sent, so two overlapping sweeps cannot enqueue duplicate
 * digests. If the enqueue itself fails, the claim is released for the next
 * sweep. The consumer re-checks the rows and also sets `email_sent_at`, so
 * queue redeliveries stay guarded by the `email_log` status as well.
 *
 * Returns the number of digests enqueued.
 */
export async function escalateCriticalNotifications(env: Env, now = Date.now()): Promise<number> {
  const db = createDb(env.DB);
  const due = await db
    .select({
      id: notifications.id,
      userId: notifications.userId,
      type: notifications.type,
    })
    .from(notifications)
    .where(
      and(
        eq(notifications.critical, true),
        lte(notifications.escalationDueAt, now),
        isNull(notifications.readAt),
        isNull(notifications.acknowledgedAt),
        isNull(notifications.emailSentAt),
      ),
    )
    .orderBy(notifications.userId, notifications.escalationDueAt, notifications.id);

  if (due.length === 0) return 0;

  const byUser = new Map<string, DueNotification[]>();
  for (const row of due) {
    const rows = byUser.get(row.userId);
    if (rows) rows.push(row);
    else byUser.set(row.userId, [row]);
  }
  const userIds = [...byUser.keys()];

  const [recipients, preferences] = await Promise.all([
    db
      .select({ id: users.id, email: users.email, status: users.status })
      .from(users)
      .where(inArray(users.id, userIds)),
    db
      .select({
        userId: notificationPreferences.userId,
        type: notificationPreferences.type,
        email: notificationPreferences.email,
      })
      .from(notificationPreferences)
      .where(inArray(notificationPreferences.userId, userIds)),
  ]);
  const recipientById = new Map(recipients.map((row) => [row.id, row]));
  const preferenceByKey = new Map(
    preferences.map((row) => [`${row.userId}\u0000${row.type}`, row]),
  );

  let enqueued = 0;
  for (const [userId, rows] of byUser) {
    // Re-check active status and the per-type email preference at sweep time.
    const recipient = recipientById.get(userId);
    if (!recipient || recipient.status !== 'active') continue;

    const eligible = rows.filter((row) =>
      isEmailPreferenceOn(row.type, preferenceByKey.get(`${userId}\u0000${row.type}`)),
    );
    if (eligible.length === 0) continue;

    // Claim the whole group so the overflow beyond the cap is covered by this
    // digest instead of producing a second email on the next sweep.
    const claimed = await db
      .update(notifications)
      .set({ emailSentAt: now })
      .where(
        and(
          inArray(
            notifications.id,
            eligible.map((row) => row.id),
          ),
          isNull(notifications.readAt),
          isNull(notifications.acknowledgedAt),
          isNull(notifications.emailSentAt),
        ),
      )
      .returning({ id: notifications.id });
    if (claimed.length === 0) continue;

    const claimedIds = new Set(claimed.map((row) => row.id));
    const included = eligible.filter((row) => claimedIds.has(row.id)).slice(0, MAX_DIGEST_ITEMS);
    if (included.length === 0) continue;

    try {
      await enqueueEmail(
        env,
        {
          type: 'critical_digest',
          userId,
          to: recipient.email,
          notificationIds: included.map((row) => row.id),
          overflowCount: claimedIds.size - included.length,
        },
        now,
      );
      enqueued += 1;
    } catch {
      // The email_log row is already failed; release the claim so a later
      // sweep can retry instead of losing the escalation silently.
      await db
        .update(notifications)
        .set({ emailSentAt: null })
        .where(and(inArray(notifications.id, [...claimedIds]), eq(notifications.emailSentAt, now)))
        .run();
    }
  }

  return enqueued;
}
