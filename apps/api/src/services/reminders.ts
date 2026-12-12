import {
  AppError,
  createIdGenerator,
  type CreateReminderInput,
  type ReminderDto,
  type ReminderStatus,
} from '@collab/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import { notifications, reminders, type ReminderRow } from '../db/schema';
import type { Env } from '../env';

const MAX_AHEAD_MS = 365 * 24 * 60 * 60 * 1000;
const ids = createIdGenerator();

export type ReminderScope = 'pending' | 'past' | 'all';

function toDto(row: ReminderRow): ReminderDto {
  return {
    id: row.id,
    text: row.text,
    remindAt: row.remindAt,
    status: row.status,
    sourceChannelId: row.sourceChannelId,
    sourceMessageId: row.sourceMessageId,
    createdAt: row.createdAt,
    sentAt: row.sentAt,
    acknowledgedAt: row.acknowledgedAt,
  };
}

async function ownedReminder(db: Database, userId: string, id: string): Promise<ReminderRow> {
  const row = await db
    .select()
    .from(reminders)
    .where(and(eq(reminders.id, id), eq(reminders.userId, userId)))
    .get();
  if (!row) throw new AppError('not_found');
  return row;
}

/**
 * `GET /reminders`. Pending is the documented default; `past` lists sent,
 * acknowledged and cancelled reminders newest first for the management page.
 */
export async function listReminders(
  env: Env,
  userId: string,
  scope: ReminderScope = 'pending',
): Promise<ReminderDto[]> {
  const db = createDb(env.DB);
  const pastStatuses: ReminderStatus[] = ['sent', 'acknowledged', 'cancelled'];

  if (scope === 'pending') {
    const rows = await db
      .select()
      .from(reminders)
      .where(and(eq(reminders.userId, userId), eq(reminders.status, 'pending')))
      .orderBy(asc(reminders.remindAt));
    return rows.map(toDto);
  }
  if (scope === 'past') {
    const rows = await db
      .select()
      .from(reminders)
      .where(and(eq(reminders.userId, userId), inArray(reminders.status, pastStatuses)))
      .orderBy(desc(reminders.remindAt))
      .limit(100);
    return rows.map(toDto);
  }

  const rows = await db
    .select()
    .from(reminders)
    .where(eq(reminders.userId, userId))
    .orderBy(desc(reminders.remindAt))
    .limit(200);
  return rows.map(toDto);
}

/** `POST /reminders` (the UI equivalent of `/remind`). */
export async function createReminder(
  env: Env,
  userId: string,
  input: CreateReminderInput,
  now = Date.now(),
): Promise<ReminderDto> {
  const text = input.text.trim();
  if (text.length === 0) {
    throw new AppError('validation_failed', 'Add what the reminder should say', {
      field: 'text',
    });
  }
  if (!Number.isSafeInteger(input.remindAt) || input.remindAt <= now) {
    throw new AppError('validation_failed', 'Choose a time in the future', {
      field: 'remindAt',
    });
  }
  if (input.remindAt - now > MAX_AHEAD_MS) {
    throw new AppError('validation_failed', 'Reminders can be at most one year away', {
      field: 'remindAt',
    });
  }

  const db = createDb(env.DB);
  const row: ReminderRow = {
    id: ids.ulid(),
    userId,
    text,
    remindAt: input.remindAt,
    status: 'pending',
    sourceChannelId: null,
    sourceMessageId: null,
    createdAt: now,
    sentAt: null,
    acknowledgedAt: null,
  };
  await db.insert(reminders).values(row);
  return toDto(row);
}

/** `DELETE /reminders/:id`; only a pending reminder can be cancelled. */
export async function cancelReminder(env: Env, userId: string, id: string): Promise<void> {
  const db = createDb(env.DB);
  const row = await ownedReminder(db, userId, id);
  if (row.status !== 'pending') {
    throw new AppError('conflict', 'Only pending reminders can be cancelled');
  }
  await db
    .update(reminders)
    .set({ status: 'cancelled' })
    .where(and(eq(reminders.id, id), eq(reminders.status, 'pending')));
}

/**
 * `POST /reminders/:id/ack` ("Done"). Acknowledges the reminder and its
 * `reminder.due` notification, which also clears email escalation because the
 * escalation sweep only looks at unacknowledged notifications.
 */
export async function acknowledgeReminder(
  env: Env,
  userId: string,
  id: string,
  now = Date.now(),
): Promise<ReminderDto> {
  const db = createDb(env.DB);
  const row = await ownedReminder(db, userId, id);
  if (row.status === 'cancelled') {
    throw new AppError('conflict', 'A cancelled reminder cannot be acknowledged');
  }
  const acknowledgedAt = row.acknowledgedAt ?? now;
  await db.batch([
    db
      .update(reminders)
      .set({ status: 'acknowledged', acknowledgedAt })
      .where(eq(reminders.id, row.id)),
    db
      .update(notifications)
      .set({ acknowledgedAt, readAt: now })
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.type, 'reminder.due'),
          eq(notifications.entityId, row.id),
        ),
      ),
  ]);
  return toDto({ ...row, status: 'acknowledged', acknowledgedAt });
}
