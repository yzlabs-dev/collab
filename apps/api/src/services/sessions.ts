import { createIdGenerator } from '@collab/shared';
import { and, desc, eq, gt, isNull, lt, ne } from 'drizzle-orm';
import type { Database } from '../db/client';
import { sessions, users, type UserRow } from '../db/schema';
import { randomToken, sha256Hex } from '../lib/crypto';
import {
  disablePushSubscriptionsForSession,
  disablePushSubscriptionsForUser,
} from '../lib/push/subscriptions';
import type { Env } from '../env';

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const ABSOLUTE_MAX_MS = 180 * 24 * 60 * 60 * 1000;
export const SLIDING_INTERVAL_MS = 60 * 60 * 1000;

const ids = createIdGenerator();

/** What auth middleware exposes as `c.var.user`; role always comes from the DB. */
export type AuthUser = Pick<
  UserRow,
  'id' | 'email' | 'name' | 'avatarUrl' | 'role' | 'status' | 'timezone'
>;

export interface AuthSession {
  id: string;
  userId: string;
  createdAt: number;
  lastUsedAt: number;
  expiresAt: number;
  userAgent: string | null;
  country: string | null;
}

export interface ValidatedSession {
  user: AuthUser;
  session: AuthSession;
}

export interface CreatedSession {
  /** Raw token for the cookie. Never stored or logged. */
  token: string;
  session: AuthSession;
}

function toAuthSession(row: typeof sessions.$inferSelect): AuthSession {
  return {
    id: row.id,
    userId: row.userId,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    userAgent: row.userAgent,
    country: row.country,
  };
}

function requestMetadata(request: Request): { userAgent: string | null; country: string | null } {
  const userAgent = request.headers.get('user-agent');
  const country = request.headers.get('cf-ipcountry');
  return {
    userAgent: userAgent ? userAgent.slice(0, 255) : null,
    country: country ? country.slice(0, 8).toUpperCase() : null,
  };
}

/**
 * Creates a session row. The raw token only exists in memory and in the
 * Set-Cookie header; the database stores its SHA-256 hex.
 */
export async function createSession(
  db: Database,
  user: Pick<UserRow, 'id'>,
  request: Request,
  now = Date.now(),
): Promise<CreatedSession> {
  const token = randomToken(32);
  const id = ids.ulid();
  const meta = requestMetadata(request);
  const session: AuthSession = {
    id,
    userId: user.id,
    createdAt: now,
    lastUsedAt: now,
    expiresAt: now + SESSION_TTL_MS,
    userAgent: meta.userAgent,
    country: meta.country,
  };

  await db
    .insert(sessions)
    .values({ ...session, tokenHash: await sha256Hex(token) })
    .run();

  return { token, session };
}

/**
 * Loads session + user in one query. Rejects revoked, idle-expired, past the
 * 180-day absolute cap, or disabled-user sessions. Slides expiry at most once
 * per hour, never beyond the absolute cap.
 */
export async function validateSession(
  db: Database,
  rawToken: string,
  now = Date.now(),
): Promise<ValidatedSession | null> {
  if (!rawToken) {
    return null;
  }

  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, await sha256Hex(rawToken)))
    .limit(1);

  if (!row) {
    return null;
  }

  const { session, user } = row;
  const absoluteCap = session.createdAt + ABSOLUTE_MAX_MS;
  if (
    session.revokedAt !== null ||
    session.expiresAt <= now ||
    now >= absoluteCap ||
    user.status !== 'active'
  ) {
    return null;
  }

  let effective = session;
  if (now - session.lastUsedAt >= SLIDING_INTERVAL_MS) {
    const expiresAt = Math.min(now + SESSION_TTL_MS, absoluteCap);
    await db
      .update(sessions)
      .set({ lastUsedAt: now, expiresAt })
      .where(
        and(
          eq(sessions.id, session.id),
          isNull(sessions.revokedAt),
          lt(sessions.lastUsedAt, now - SLIDING_INTERVAL_MS + 1),
        ),
      )
      .run();
    effective = { ...session, lastUsedAt: now, expiresAt };
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      role: user.role,
      status: user.status,
      timezone: user.timezone,
    },
    session: toAuthSession(effective),
  };
}

export async function revokeSession(
  db: Database,
  sessionId: string,
  userId: string,
  now = Date.now(),
): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .run();
}

export async function revokeOthers(
  db: Database,
  userId: string,
  keepSessionId: string,
  now = Date.now(),
): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(
      and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId), isNull(sessions.revokedAt)),
    )
    .run();
}

export async function revokeAllForUser(
  db: Database,
  userId: string,
  now = Date.now(),
): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .run();
}

/** Active sessions, most recently used first. */
export async function listSessions(
  db: Database,
  userId: string,
  now = Date.now(),
): Promise<AuthSession[]> {
  const rows = await db
    .select()
    .from(sessions)
    .where(
      and(eq(sessions.userId, userId), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)),
    )
    .orderBy(desc(sessions.lastUsedAt))
    .limit(100);
  return rows.map(toAuthSession);
}

export interface SessionRevokedEvent {
  userId: string;
  sessionId: string;
}

/**
 * Tells the user's `UserDO` to send `session.revoked` and close that socket,
 * and disables the push subscriptions bound to the revoked session so a
 * signed-out device stops receiving notifications.
 */
export async function notifySessionRevoked(env: Env, event: SessionRevokedEvent): Promise<void> {
  await env.USER_DO.get(env.USER_DO.idFromName(event.userId)).disconnectSession(event.sessionId);
  await disablePushSubscriptionsForSession(env, event.sessionId);
}

export interface DisconnectAllEvent {
  userId: string;
}

/** Closes every socket (disable flow) and disables all of the user’s push subscriptions. */
export async function notifyDisconnectAll(env: Env, event: DisconnectAllEvent): Promise<void> {
  await env.USER_DO.get(env.USER_DO.idFromName(event.userId)).disconnectAll();
  await disablePushSubscriptionsForUser(env, event.userId);
}
