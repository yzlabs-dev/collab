import { and, asc, eq, lte } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { createDb } from '../db/client';
import { reminders } from '../db/schema';
import type { Env } from '../env';
import { emitActivity, flushActivity } from '../services/activity';

const DUE_LIMIT = 100;

/**
 * Per-minute personal-reminder dispatch (`docs/NOTIFICATIONS_AND_EVENTS.md`
 * §7.1). Due pending reminders are marked sent and one `reminder.due` activity
 * event per reminder feeds the notification pipeline. Running twice is safe:
 * the second run finds nothing pending.
 */
export async function dispatchDueReminders(env: Env, now = Date.now()): Promise<number> {
  const db = createDb(env.DB);
  const due = await db
    .select()
    .from(reminders)
    .where(and(eq(reminders.status, 'pending'), lte(reminders.remindAt, now)))
    .orderBy(asc(reminders.remindAt))
    .limit(DUE_LIMIT);

  if (due.length === 0) return 0;

  const statements: BatchItem<'sqlite'>[] = [];
  const activityIds: string[] = [];
  for (const reminder of due) {
    statements.push(
      db
        .update(reminders)
        .set({ status: 'sent', sentAt: now })
        .where(and(eq(reminders.id, reminder.id), eq(reminders.status, 'pending'))),
    );
    const activity = emitActivity(env, undefined, {
      type: 'reminder.due',
      actorId: null,
      entityType: 'reminder',
      entityId: reminder.id,
      audience: 'user',
      audienceUserId: reminder.userId,
      payload: {},
    });
    statements.push(activity.insert);
    activityIds.push(activity.id);
  }

  await db.batch(statements as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  await flushActivity(env, undefined, activityIds);
  return due.length;
}
