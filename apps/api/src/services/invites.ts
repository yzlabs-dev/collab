import { AppError, createIdGenerator, type InviteDto, type InviteStatus } from '@collab/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Database } from '../db/client';
import { createDb } from '../db/client';
import { invites, users, type InviteRow } from '../db/schema';
import type { Env } from '../env';
import { enqueueEmail } from '../lib/email/enqueue';
import { randomToken, sha256Hex } from '../lib/crypto';
import { normalizeEmail } from '../lib/email';

const ids = createIdGenerator();
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RESENDS = 5;

export interface Invitee {
  id: string;
  name: string;
}

export interface ValidInvite {
  invite: InviteRow;
  invitedByName: string;
}

export function inviteStatus(invite: InviteRow, now = Date.now()): InviteStatus {
  if (invite.acceptedAt !== null) {
    return 'accepted';
  }
  if (invite.revokedAt !== null) {
    return 'revoked';
  }
  if (invite.expiresAt <= now) {
    return 'expired';
  }
  return 'open';
}

function maskEmail(email: string): string {
  const at = email.indexOf('@');
  const local = at > 0 ? email.slice(0, at) : email;
  const domain = at > 0 ? email.slice(at + 1) : '';
  return `${local.slice(0, 1)}***@${domain}`;
}

function toDto(invite: InviteRow, invitedByName: string, now: number): InviteDto {
  return {
    id: invite.id,
    email: invite.email,
    status: inviteStatus(invite, now),
    invitedBy: invitedByName,
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    lastSentAt: invite.lastSentAt,
    sendCount: invite.sendCount,
  };
}

/**
 * Creates an invite for a normalized email. Rejects existing users and any
 * still-open invite (expired invites stay open until revoked or resent).
 */
export async function createInvite(
  env: Env,
  actor: Invitee,
  rawEmail: string,
  now = Date.now(),
): Promise<InviteDto> {
  const db = createDb(env.DB);
  const email = normalizeEmail(rawEmail);

  const [existingUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  if (existingUser) {
    throw new AppError('conflict', 'A user with this email already exists', {
      reason: 'email_in_use',
    });
  }

  const [openInvite] = await db
    .select({ id: invites.id })
    .from(invites)
    .where(and(eq(invites.email, email), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
    .limit(1);
  if (openInvite) {
    throw new AppError('conflict', 'An invite for this email is already open', {
      reason: 'invite_open',
    });
  }

  const token = randomToken(32);
  const expiresAt = now + INVITE_TTL_MS;
  const invite: InviteRow = {
    id: ids.ulid(),
    email,
    tokenHash: await sha256Hex(token),
    invitedBy: actor.id,
    createdAt: now,
    expiresAt,
    lastSentAt: now,
    sendCount: 1,
    acceptedAt: null,
    acceptedUserId: null,
    revokedAt: null,
  };

  await db.insert(invites).values(invite).run();
  await sendInviteEmail(env, invite, token, actor.name);

  // TODO(T019): emit invite.created activity event once the event helper exists.
  return toDto(invite, actor.name, now);
}

async function sendInviteEmail(
  env: Env,
  invite: InviteRow,
  token: string,
  invitedByName: string,
): Promise<void> {
  await enqueueEmail(env, {
    type: 'invite',
    inviteId: invite.id,
    to: invite.email,
    token,
    invitedByName,
    expiresAt: invite.expiresAt,
  });
}

/**
 * Rotates the token and extends expiry. The previous link stops working
 * immediately. The schema has no per-day counter, so the cap is enforced as
 * five resends over the invite's lifetime (stricter than the spec's 5/day).
 */
export async function resendInvite(
  env: Env,
  inviteId: string,
  actor: Invitee,
  now = Date.now(),
): Promise<void> {
  const db = createDb(env.DB);
  const [invite] = await db.select().from(invites).where(eq(invites.id, inviteId)).limit(1);
  if (!invite || invite.acceptedAt !== null || invite.revokedAt !== null) {
    throw new AppError('not_found');
  }
  if (invite.sendCount >= MAX_RESENDS + 1) {
    throw new AppError('rate_limited', 'Resend limit reached for this invite');
  }

  const token = randomToken(32);
  const expiresAt = now + INVITE_TTL_MS;
  await db
    .update(invites)
    .set({
      tokenHash: await sha256Hex(token),
      expiresAt,
      lastSentAt: now,
      sendCount: invite.sendCount + 1,
    })
    .where(eq(invites.id, inviteId))
    .run();

  await sendInviteEmail(env, { ...invite, expiresAt }, token, actor.name);
}

export async function revokeInvite(
  db: Database,
  inviteId: string,
  now = Date.now(),
): Promise<void> {
  const revoked = await db
    .update(invites)
    .set({ revokedAt: now })
    .where(and(eq(invites.id, inviteId), isNull(invites.acceptedAt), isNull(invites.revokedAt)))
    .returning({ id: invites.id });
  if (revoked.length === 0) {
    throw new AppError('not_found');
  }
  // TODO(T019): emit invite.revoked activity event once the event helper exists.
}

export async function listInvites(
  db: Database,
  status?: InviteStatus,
  now = Date.now(),
): Promise<InviteDto[]> {
  const rows = await db
    .select({ invite: invites, invitedByName: users.name })
    .from(invites)
    .leftJoin(users, eq(users.id, invites.invitedBy))
    .orderBy(desc(invites.createdAt))
    .limit(200);

  return rows
    .map((row) => toDto(row.invite, row.invitedByName ?? '', now))
    .filter((invite) => !status || invite.status === status);
}

/**
 * Looks up a usable invite by raw token. Returns null for unknown, accepted,
 * revoked and expired tokens so callers cannot distinguish them.
 */
export async function validateInviteToken(
  db: Database,
  rawToken: string,
  now = Date.now(),
): Promise<ValidInvite | null> {
  if (!rawToken) {
    return null;
  }
  const [row] = await db
    .select({ invite: invites, invitedByName: users.name })
    .from(invites)
    .leftJoin(users, eq(users.id, invites.invitedBy))
    .where(eq(invites.tokenHash, await sha256Hex(rawToken)))
    .limit(1);

  if (!row || inviteStatus(row.invite, now) !== 'open') {
    return null;
  }
  return { invite: row.invite, invitedByName: row.invitedByName ?? '' };
}

export function maskedInviteEmail(invite: InviteRow): string {
  return maskEmail(invite.email);
}
