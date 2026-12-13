import { AppError, createIdGenerator, DEFAULT_TIMEZONE } from '@collab/shared';
import type { BatchItem } from 'drizzle-orm/batch';
import { and, eq, isNull } from 'drizzle-orm';
import type { AppConfig, Env } from '../../env';
import { createDb, type Database } from '../../db/client';
import {
  channelMembers,
  channels,
  invites,
  oauthIdentities,
  users,
  type InviteRow,
  type UserRow,
} from '../../db/schema';
import { ensureBootstrap, WORKSPACE_GENERAL_NAME } from '../bootstrap';
import { inviteStatus } from '../invites';
import {
  base64UrlDecodeBytes,
  base64UrlEncodeBytes,
  constantTimeEqual,
  randomToken,
  sha256Hex,
  signHmac,
  verifyHmac,
} from '../../lib/crypto';
import { normalizeEmail } from '../../lib/email';
import { createSession } from '../sessions';

const ids = createIdGenerator();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const STATE_TTL_MS = 10 * 60 * 1000;
const JWKS_TTL_MS = 60 * 60 * 1000;

export interface OAuthState {
  state: string;
  nonce: string;
  verifier: string;
  exp: number;
  inviteTokenHash?: string;
  /** Raw token kept only to redirect a mismatched email back to the invite page. */
  inviteToken?: string;
  next?: string;
}

export interface GoogleClaims {
  iss: string;
  aud: string | string[];
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
  nonce?: string;
  exp: number;
  iat?: number;
}

export interface BeginResult {
  url: string;
  cookie: string;
}

export interface CallbackResult {
  redirectTo: string;
  sessionToken?: string;
}

interface GoogleEndpoints {
  authorize: string;
  token: string;
  jwks: string;
}

interface CachedJwks {
  expiresAt: number;
  keys: JsonWebKey[];
}

const jwksCache = new Map<string, CachedJwks>();

/**
 * Google endpoints. `GOOGLE_OAUTH_BASE_URL` and `GOOGLE_JWKS_URL` overrides are
 * honoured only outside production (AUTH_AND_PERMISSIONS.md §4.3).
 */
export function googleEndpoints(env: Env, config: AppConfig): GoogleEndpoints {
  const canOverride = config.ENVIRONMENT === 'test' || config.ENVIRONMENT === 'development';
  const baseOverride = canOverride ? env.GOOGLE_OAUTH_BASE_URL?.replace(/\/$/, '') : undefined;
  return {
    authorize: baseOverride
      ? `${baseOverride}/authorize`
      : 'https://accounts.google.com/o/oauth2/v2/auth',
    token: baseOverride ? `${baseOverride}/token` : 'https://oauth2.googleapis.com/token',
    jwks:
      canOverride && env.GOOGLE_JWKS_URL
        ? env.GOOGLE_JWKS_URL
        : 'https://www.googleapis.com/oauth2/v3/certs',
  };
}

function redirectUri(config: AppConfig): string {
  return `${config.APP_ORIGIN.replace(/\/$/, '')}/api/v1/auth/google/callback`;
}

export function sanitizeNext(value: string | undefined): string | undefined {
  if (!value || value.length > 512) {
    return undefined;
  }
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return undefined;
  }
  return value;
}

export async function signOAuthState(payload: OAuthState, secret: string): Promise<string> {
  const body = base64UrlEncodeBytes(encoder.encode(JSON.stringify(payload)));
  return `${body}.${await signHmac(body, secret)}`;
}

export async function verifyOAuthState(
  value: string,
  secret: string,
  now = Date.now(),
): Promise<OAuthState | null> {
  const dot = value.lastIndexOf('.');
  if (dot <= 0) {
    return null;
  }
  const body = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  if (!(await verifyHmac(body, signature, secret))) {
    return null;
  }

  try {
    const parsed = JSON.parse(decoder.decode(base64UrlDecodeBytes(body))) as Partial<OAuthState>;
    if (
      typeof parsed.state !== 'string' ||
      typeof parsed.nonce !== 'string' ||
      typeof parsed.verifier !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= now
    ) {
      return null;
    }
    return parsed as OAuthState;
  } catch {
    return null;
  }
}

async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(verifier));
  return base64UrlEncodeBytes(new Uint8Array(digest));
}

export async function beginGoogleSignIn(
  env: Env,
  config: AppConfig,
  input: { inviteToken?: string; next?: string },
  now = Date.now(),
): Promise<BeginResult> {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !config.COOKIE_SIGNING_SECRET) {
    throw new AppError('internal', 'Google OAuth is not configured');
  }

  const db = createDb(env.DB);
  const state = randomToken(32);
  const nonce = randomToken(32);
  const verifier = randomToken(32);

  let loginHint: string | undefined;
  let inviteTokenHash: string | undefined;
  let inviteToken: string | undefined;
  if (input.inviteToken) {
    const invite = await findOpenInviteByToken(db, input.inviteToken, now);
    if (invite) {
      loginHint = invite.email;
      inviteTokenHash = await sha256Hex(input.inviteToken);
      inviteToken = input.inviteToken;
    }
  }

  const payload: OAuthState = {
    state,
    nonce,
    verifier,
    exp: now + STATE_TTL_MS,
    ...(inviteTokenHash ? { inviteTokenHash } : {}),
    ...(inviteToken ? { inviteToken } : {}),
    ...(sanitizeNext(input.next) ? { next: sanitizeNext(input.next) } : {}),
  };

  const url = new URL(googleEndpoints(env, config).authorize);
  url.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
  url.searchParams.set('redirect_uri', redirectUri(config));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('code_challenge', await codeChallenge(verifier));
  url.searchParams.set('code_challenge_method', 'S256');
  if (loginHint) {
    url.searchParams.set('login_hint', loginHint);
  }

  return {
    url: url.toString(),
    cookie: await signOAuthState(payload, config.COOKIE_SIGNING_SECRET),
  };
}

async function exchangeCode(
  env: Env,
  config: AppConfig,
  code: string,
  verifier: string,
): Promise<string> {
  const response = await fetch(googleEndpoints(env, config).token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: env.GOOGLE_CLIENT_ID ?? '',
      client_secret: env.GOOGLE_CLIENT_SECRET ?? '',
      redirect_uri: redirectUri(config),
      code_verifier: verifier,
    }).toString(),
  });
  if (!response.ok) {
    throw new Error(`Google token exchange failed with status ${response.status}`);
  }
  const body = (await response.json()) as { id_token?: unknown };
  if (typeof body.id_token !== 'string' || body.id_token.length === 0) {
    throw new Error('Google token response did not include an id_token');
  }
  return body.id_token;
}

async function getJwks(env: Env, config: AppConfig, now: number): Promise<JsonWebKey[]> {
  const url = googleEndpoints(env, config).jwks;
  const cached = jwksCache.get(url);
  if (cached && cached.expiresAt > now) {
    return cached.keys;
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`JWKS fetch failed with status ${response.status}`);
  }
  const body = (await response.json()) as { keys?: unknown };
  if (!Array.isArray(body.keys)) {
    throw new Error('JWKS response did not contain keys');
  }
  const keys = body.keys as JsonWebKey[];
  jwksCache.set(url, { expiresAt: now + JWKS_TTL_MS, keys });
  return keys;
}

function decodeJsonSegment(segment: string): unknown {
  return JSON.parse(decoder.decode(base64UrlDecodeBytes(segment)));
}

export async function verifyIdToken(
  env: Env,
  config: AppConfig,
  idToken: string,
  expectedNonce: string,
  now = Date.now(),
): Promise<GoogleClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed ID token');
  }
  const [headerB64, payloadB64, signatureB64] = parts as [string, string, string];
  const header = decodeJsonSegment(headerB64) as { alg?: unknown; kid?: unknown };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('Unsupported ID token header');
  }

  const keys = await getJwks(env, config, now);
  const jwk = keys.find((key) => (key as JsonWebKey & { kid?: string }).kid === header.kid);
  if (!jwk) {
    throw new Error('Unknown ID token key');
  }

  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlDecodeBytes(signatureB64) as unknown as BufferSource,
    encoder.encode(`${headerB64}.${payloadB64}`),
  );
  if (!valid) {
    throw new Error('Invalid ID token signature');
  }

  const claims = decodeJsonSegment(payloadB64) as GoogleClaims;
  const issuer = claims.iss;
  if (issuer !== 'https://accounts.google.com' && issuer !== 'accounts.google.com') {
    throw new Error('Invalid ID token issuer');
  }
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!env.GOOGLE_CLIENT_ID || !audience.includes(env.GOOGLE_CLIENT_ID)) {
    throw new Error('Invalid ID token audience');
  }
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now - 60_000) {
    throw new Error('ID token expired');
  }
  if (typeof claims.nonce !== 'string' || !constantTimeEqual(claims.nonce, expectedNonce)) {
    throw new Error('Invalid ID token nonce');
  }
  if (claims.email_verified !== true) {
    throw new Error('Google email is not verified');
  }
  return claims;
}

function userFromClaims(claims: GoogleClaims, id: string, now: number): UserRow {
  const localPart = claims.email.slice(0, claims.email.indexOf('@'));
  return {
    id,
    email: claims.email,
    name: (claims.name?.trim() || localPart || 'Member').slice(0, 100),
    avatarUrl: safeAvatar(claims.picture),
    role: 'member',
    status: 'active',
    timezone: DEFAULT_TIMEZONE,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
    disabledAt: null,
  };
}

function safeAvatar(picture: string | undefined): string | null {
  if (!picture) {
    return null;
  }
  try {
    const url = new URL(picture);
    return url.protocol === 'https:' ? url.toString().slice(0, 500) : null;
  } catch {
    return null;
  }
}

async function findOpenInviteByToken(
  db: Database,
  rawToken: string,
  now: number,
): Promise<InviteRow | null> {
  const [invite] = await db
    .select()
    .from(invites)
    .where(eq(invites.tokenHash, await sha256Hex(rawToken)))
    .limit(1);
  return invite && inviteStatus(invite, now) === 'open' ? invite : null;
}

async function identityBySub(db: Database, sub: string) {
  const [row] = await db
    .select({ identity: oauthIdentities, user: users })
    .from(oauthIdentities)
    .innerJoin(users, eq(users.id, oauthIdentities.userId))
    .where(and(eq(oauthIdentities.provider, 'google'), eq(oauthIdentities.providerSubject, sub)))
    .limit(1);
  return row ?? null;
}

async function signIn(
  db: Database,
  user: UserRow,
  request: Request,
  redirectTo: string,
  now: number,
): Promise<CallbackResult> {
  const { token } = await createSession(db, user, request, now);
  await db.update(users).set({ lastLoginAt: now }).where(eq(users.id, user.id)).run();
  return { redirectTo, sessionToken: token };
}

export async function completeGoogleSignIn(
  env: Env,
  config: AppConfig,
  input: { code: string; state: string; cookie: string | undefined; request: Request },
  now = Date.now(),
): Promise<CallbackResult> {
  const fail = (error: string): CallbackResult => ({ redirectTo: `/login?error=${error}` });
  const secret = config.COOKIE_SIGNING_SECRET;
  if (!secret) {
    return fail('oauth_failed');
  }
  const payload = input.cookie ? await verifyOAuthState(input.cookie, secret, now) : null;
  if (!payload || !constantTimeEqual(payload.state, input.state)) {
    return fail('oauth_failed');
  }

  let claims: GoogleClaims;
  try {
    const idToken = await exchangeCode(env, config, input.code, payload.verifier);
    claims = await verifyIdToken(env, config, idToken, payload.nonce, now);
  } catch {
    return fail('oauth_failed');
  }

  let email: string;
  try {
    email = normalizeEmail(claims.email);
  } catch {
    return fail('oauth_failed');
  }
  const db = createDb(env.DB);
  // A fresh deployment has no users yet; seed the configured admin and
  // #general before deciding the account has no access.
  await ensureBootstrap(env);
  const redirectTo = payload.next ?? '/';

  if (payload.inviteTokenHash || payload.inviteToken) {
    const tokenHash = payload.inviteTokenHash ?? (await sha256Hex(payload.inviteToken ?? ''));
    const [invite] = await db
      .select()
      .from(invites)
      .where(eq(invites.tokenHash, tokenHash))
      .limit(1);

    if (!invite || inviteStatus(invite, now) !== 'open') {
      return fail('invite_invalid');
    }
    if (invite.email !== email) {
      return {
        redirectTo: payload.inviteToken
          ? `/invite/${encodeURIComponent(payload.inviteToken)}?error=email_mismatch`
          : '/login?error=email_mismatch',
      };
    }

    const user = userFromClaims(claims, ids.ulid(), now);
    const [general] = await db
      .select({ id: channels.id })
      .from(channels)
      .where(
        and(
          eq(channels.kind, 'workspace'),
          eq(channels.name, WORKSPACE_GENERAL_NAME),
          isNull(channels.deletedAt),
        ),
      )
      .limit(1);

    const statements = [
      db.insert(users).values(user),
      db.insert(oauthIdentities).values({
        id: ids.ulid(),
        userId: user.id,
        provider: 'google',
        providerSubject: claims.sub,
        email,
        createdAt: now,
      }),
      db
        .update(invites)
        .set({ acceptedAt: now, acceptedUserId: user.id })
        .where(
          and(eq(invites.id, invite.id), isNull(invites.acceptedAt), isNull(invites.revokedAt)),
        ),
      ...(general
        ? [
            db
              .insert(channelMembers)
              .values({ channelId: general.id, userId: user.id, joinedAt: now })
              .onConflictDoNothing(),
          ]
        : []),
    ];

    try {
      await db.batch(statements as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    } catch {
      // A concurrent callback may have won the unique email/identity. If the
      // resulting user is usable, sign in idempotently.
      const existing = await identityBySub(db, claims.sub);
      if (existing && existing.user.status === 'active') {
        return signIn(db, existing.user, input.request, redirectTo, now);
      }
      return fail('invite_invalid');
    }

    // TODO(T019): emit invite.accepted activity event once the event helper exists.
    return signIn(db, user, input.request, redirectTo, now);
  }

  const identity = await identityBySub(db, claims.sub);
  if (identity) {
    if (identity.user.status !== 'active') {
      return fail('no_access');
    }
    const patched = { ...identity.user };
    if (!patched.avatarUrl && safeAvatar(claims.picture)) {
      patched.avatarUrl = safeAvatar(claims.picture);
      await db
        .update(users)
        .set({ avatarUrl: patched.avatarUrl })
        .where(eq(users.id, patched.id))
        .run();
    }
    return signIn(db, patched, input.request, redirectTo, now);
  }

  const [matchingUser] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!matchingUser || matchingUser.status !== 'active') {
    return fail('no_access');
  }

  const [existingIdentity] = await db
    .select({ id: oauthIdentities.id })
    .from(oauthIdentities)
    .where(eq(oauthIdentities.userId, matchingUser.id))
    .limit(1);
  if (existingIdentity) {
    return fail('no_access');
  }

  const linked: UserRow = {
    ...matchingUser,
    avatarUrl: matchingUser.avatarUrl ?? safeAvatar(claims.picture),
    updatedAt: now,
  };
  await db.batch([
    db.insert(oauthIdentities).values({
      id: ids.ulid(),
      userId: linked.id,
      provider: 'google',
      providerSubject: claims.sub,
      email,
      createdAt: now,
    }),
    db
      .update(users)
      .set({ avatarUrl: linked.avatarUrl, updatedAt: now })
      .where(eq(users.id, linked.id)),
  ]);
  return signIn(db, linked, input.request, redirectTo, now);
}
