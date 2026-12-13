import { DEFAULT_TIMEZONE, Email } from '@collab/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { createIdGenerator } from '@collab/shared';
import { createDb, type Database } from '../db/client';
import { channelMembers, channels, users, type ChannelRow } from '../db/schema';

/** Workspace channel name as stored; the UI renders it with a `#` prefix. */
export const WORKSPACE_GENERAL_NAME = 'general';

const ids = createIdGenerator();

export interface BootstrapEnv {
  DB: D1Database;
  BOOTSTRAP_ADMIN_EMAIL?: string;
}

export class BootstrapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BootstrapError';
  }
}

/** Isolate-local guards: the check runs once, concurrent callers share it. */
let bootstrapped = false;
let pending: Promise<void> | null = null;

/**
 * Seeds the first admin and the workspace `#general` channel when the database
 * has no users. Idempotent and safe across isolates: uniqueness is enforced by
 * `users.email` and `uq_channels_workspace_name`, and conflicts are re-read.
 */
export async function ensureBootstrap(env: BootstrapEnv): Promise<void> {
  if (bootstrapped) {
    return;
  }
  pending ??= runBootstrap(env)
    .then(() => {
      bootstrapped = true;
    })
    .finally(() => {
      pending = null;
    });
  await pending;
}

async function runBootstrap(env: BootstrapEnv): Promise<void> {
  const db = createDb(env.DB);
  const [existing] = await db.select({ id: users.id }).from(users).limit(1);
  if (existing) {
    return;
  }

  const email = bootstrapEmail(env);
  const now = Date.now();
  const localPart = email.slice(0, email.indexOf('@'));
  const id = ids.ulid();

  const inserted = await db
    .insert(users)
    .values({
      id,
      email,
      name: localPart,
      role: 'admin',
      status: 'active',
      timezone: DEFAULT_TIMEZONE,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id });

  let adminId = inserted[0]?.id;
  if (!adminId) {
    // Another isolate won the race between the empty check and this insert.
    const [winner] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    adminId = winner?.id;
  }
  if (!adminId) {
    throw new BootstrapError('Bootstrap failed: the admin user could not be created');
  }

  await ensureGeneralChannel(db, adminId, now);
}

function bootstrapEmail(env: BootstrapEnv): string {
  const raw = env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  if (!raw) {
    throw new BootstrapError(
      'BOOTSTRAP_ADMIN_EMAIL is required to create the first admin while no users exist',
    );
  }
  const result = Email.safeParse(raw);
  if (!result.success) {
    throw new BootstrapError(`Invalid BOOTSTRAP_ADMIN_EMAIL: ${result.error.issues[0]?.message}`);
  }
  return result.data;
}

function selectGeneral(db: Database) {
  return db
    .select()
    .from(channels)
    .where(
      and(
        eq(channels.kind, 'workspace'),
        eq(channels.name, WORKSPACE_GENERAL_NAME),
        isNull(channels.deletedAt),
      ),
    )
    .limit(1);
}

async function ensureGeneralChannel(
  db: Database,
  adminId: string,
  now: number,
): Promise<ChannelRow> {
  let [channel] = await selectGeneral(db);

  if (!channel) {
    try {
      await db
        .insert(channels)
        .values({
          id: ids.ulid(),
          kind: 'workspace',
          name: WORKSPACE_GENERAL_NAME,
          topic: '',
          createdBy: adminId,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    } catch {
      // Unique partial index: another isolate inserted it first.
    }
    [channel] = await selectGeneral(db);
  }

  if (!channel) {
    throw new BootstrapError('Bootstrap failed: the workspace #general channel was not created');
  }

  await db
    .insert(channelMembers)
    .values({ channelId: channel.id, userId: adminId, joinedAt: now })
    .onConflictDoNothing()
    .run();

  return channel;
}

/**
 * Adds a user to the workspace `#general`. Used by bootstrap and invite
 * acceptance (T014). Returns null if bootstrap has not created the channel.
 */
export async function joinWorkspaceGeneral(
  db: Database,
  userId: string,
  now = Date.now(),
): Promise<ChannelRow | null> {
  const [channel] = await selectGeneral(db);
  if (!channel) {
    return null;
  }
  await db
    .insert(channelMembers)
    .values({ channelId: channel.id, userId, joinedAt: now })
    .onConflictDoNothing()
    .run();
  return channel;
}
