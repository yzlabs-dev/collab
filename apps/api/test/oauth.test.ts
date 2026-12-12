import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { channelMembers, channels, invites, oauthIdentities, users } from '../src/db/schema';
import type { Env } from '../src/env';
import type { EmailJob } from '../src/lib/email/types';
import { ensureBootstrap } from '../src/services/bootstrap';
import { createInvite } from '../src/services/invites';
import { signOAuthState, type OAuthState } from '../src/services/oauth/google';
import { createOAuthStub, type OAuthStub } from './oauth-stub';
import { makeUser } from './factories';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const origin = 'http://localhost:8787';
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

let stub: OAuthStub;
let admin: Awaited<ReturnType<typeof makeUser>>;
let jobs: EmailJob[];

function testEnv(): Env {
  const queue = {
    send: async (body: unknown) => {
      jobs.push(body as EmailJob);
    },
    sendBatch: async () => {},
  } as unknown as Queue;
  return { ...bindings, Q_EMAIL: queue } as Env;
}

let requestCount = 0;

function call(env: Env, path: string, init: RequestInit = {}) {
  // T018 rate limits auth endpoints per client IP. Give each test request its
  // own simulated IP so this suite exercises OAuth, not the limiter (which has
  // its own tests in test/rate-limit.test.ts).
  requestCount += 1;
  const headers = new Headers(init.headers);
  if (!headers.has('cf-connecting-ip')) {
    headers.set(
      'cf-connecting-ip',
      `198.18.${Math.floor(requestCount / 250)}.${requestCount % 250}`,
    );
  }
  return app.fetch(new Request(`${origin}${path}`, { ...init, headers }), env, ctx);
}

function setCookies(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  return headers.getSetCookie?.() ?? [response.headers.get('set-cookie') ?? ''];
}

async function start(env: Env, query: { invite?: string; next?: string } = {}) {
  const params = new URLSearchParams();
  if (query.invite) params.set('invite', query.invite);
  if (query.next) params.set('next', query.next);
  const suffix = params.size > 0 ? `?${params.toString()}` : '';
  const response = await call(env, `/api/v1/auth/google/start${suffix}`);
  expect(response.status).toBe(302);
  const location = response.headers.get('location');
  if (!location) throw new Error('missing redirect');
  const url = new URL(location);
  const cookie = setCookies(response).find((value) => value.startsWith('__Host-oauth=')) ?? '';
  return {
    url,
    cookie,
    cookieHeader: cookie.split(';')[0] ?? '',
    state: url.searchParams.get('state') ?? '',
    nonce: url.searchParams.get('nonce') ?? '',
  };
}

async function newInvite(env: Env, email: string): Promise<{ token: string; id: string }> {
  const dto = await createInvite(env, admin, email);
  const job = [...jobs]
    .reverse()
    .find((item) => item.type === 'invite' && item.inviteId === dto.id);
  if (!job || job.type !== 'invite') throw new Error('invite job missing');
  return { token: job.token, id: dto.id };
}

async function callback(
  env: Env,
  input: {
    code: string;
    state: string;
    cookie: string;
    claims: Parameters<OAuthStub['issueCode']>[1];
  },
) {
  stub.issueCode(input.code, input.claims);
  return call(
    env,
    `/api/v1/auth/google/callback?code=${encodeURIComponent(input.code)}&state=${encodeURIComponent(input.state)}`,
    { headers: { cookie: input.cookie } },
  );
}

beforeAll(async () => {
  stub = await createOAuthStub({ clientId: 'test-client' });
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    stub.app.fetch(new Request(input as string, init)),
  );
  await ensureBootstrap({ DB: bindings.DB, BOOTSTRAP_ADMIN_EMAIL: 'seed@example.com' });
  admin = await makeUser(db, { role: 'admin', name: 'Ada Admin' });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('Google OAuth start', () => {
  it('builds a PKCE authorization URL and a 10-minute signed state cookie', async () => {
    jobs = [];
    const env = testEnv();
    const invite = await newInvite(env, 'invited@example.com');
    const result = await start(env, { invite: invite.token, next: '/projects' });

    expect(result.url.origin + result.url.pathname).toBe('https://oauth.test/authorize');
    expect(result.url.searchParams.get('client_id')).toBe('test-client');
    expect(result.url.searchParams.get('redirect_uri')).toBe(
      `${origin}/api/v1/auth/google/callback`,
    );
    expect(result.url.searchParams.get('response_type')).toBe('code');
    expect(result.url.searchParams.get('scope')).toBe('openid email profile');
    expect(result.url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(result.url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result.url.searchParams.get('login_hint')).toBe('invited@example.com');

    expect(result.cookie).toContain('HttpOnly');
    expect(result.cookie).toContain('Secure');
    expect(result.cookie).toContain('SameSite=Lax');
    expect(result.cookie).toContain('Path=/');
    expect(result.cookie).toContain('Max-Age=600');
  });

  it('only sends login_hint for valid invites', async () => {
    const env = testEnv();
    jobs = [];
    const invalid = await start(env, { invite: 'not-a-real-token' });
    expect(invalid.url.searchParams.get('login_hint')).toBeNull();

    const plain = await start(env);
    expect(plain.url.searchParams.get('login_hint')).toBeNull();
  });
});

describe('Google OAuth callback', () => {
  it('accepts an invite in one flow and signs the member in', async () => {
    jobs = [];
    const env = testEnv();
    const invite = await newInvite(env, 'newmember@example.com');
    const started = await start(env, { invite: invite.token, next: '/projects' });

    const response = await callback(env, {
      code: 'invite-code',
      state: started.state,
      cookie: started.cookieHeader,
      claims: {
        sub: 'google-sub-invite',
        email: 'newmember@example.com',
        email_verified: true,
        name: 'New Member',
        picture: 'https://lh3.googleusercontent.com/a/avatar.png',
        nonce: started.nonce,
      },
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/projects');
    const cookie = setCookies(response).find((value) => value.startsWith('session=')) ?? '';
    expect(cookie).toContain('HttpOnly');

    const [user] = await db.select().from(users).where(eq(users.email, 'newmember@example.com'));
    expect(user).toMatchObject({
      name: 'New Member',
      role: 'member',
      status: 'active',
      avatarUrl: 'https://lh3.googleusercontent.com/a/avatar.png',
    });
    expect(user?.lastLoginAt).toBeGreaterThan(0);

    const [identity] = await db
      .select()
      .from(oauthIdentities)
      .where(eq(oauthIdentities.userId, user!.id));
    expect(identity).toMatchObject({
      provider: 'google',
      providerSubject: 'google-sub-invite',
      email: 'newmember@example.com',
    });

    const [inviteRow] = await db.select().from(invites).where(eq(invites.id, invite.id));
    expect(inviteRow?.acceptedAt).not.toBeNull();
    expect(inviteRow?.acceptedUserId).toBe(user!.id);

    const [general] = await db.select().from(channels).where(eq(channels.name, 'general'));
    const members = await db
      .select()
      .from(channelMembers)
      .where(eq(channelMembers.userId, user!.id));
    expect(members[0]?.channelId).toBe(general?.id);
  });

  it('does not consume the invite when Google returns another email', async () => {
    jobs = [];
    const env = testEnv();
    const invite = await newInvite(env, 'expected@example.com');
    const started = await start(env, { invite: invite.token });

    const response = await callback(env, {
      code: 'mismatch-code',
      state: started.state,
      cookie: started.cookieHeader,
      claims: {
        sub: 'google-sub-mismatch',
        email: 'someone-else@example.com',
        email_verified: true,
        nonce: started.nonce,
      },
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(`/invite/${invite.token}?error=email_mismatch`);
    const [inviteRow] = await db.select().from(invites).where(eq(invites.id, invite.id));
    expect(inviteRow?.acceptedAt).toBeNull();
    const created = await db
      .select()
      .from(users)
      .where(eq(users.email, 'someone-else@example.com'));
    expect(created).toHaveLength(0);
  });

  it('rejects an unverified Google email before creating anything', async () => {
    jobs = [];
    const env = testEnv();
    const invite = await newInvite(env, 'unverified@example.com');
    const started = await start(env, { invite: invite.token });

    const response = await callback(env, {
      code: 'unverified-code',
      state: started.state,
      cookie: started.cookieHeader,
      claims: {
        sub: 'google-sub-unverified',
        email: 'unverified@example.com',
        email_verified: false,
        nonce: started.nonce,
      },
    });

    expect(response.headers.get('location')).toBe('/login?error=oauth_failed');
    expect(
      await db.select().from(users).where(eq(users.email, 'unverified@example.com')),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(oauthIdentities)
        .where(eq(oauthIdentities.providerSubject, 'google-sub-unverified')),
    ).toHaveLength(0);
  });

  it('rejects an invite that expired between start and callback', async () => {
    jobs = [];
    const env = testEnv();
    const invite = await newInvite(env, 'expired@example.com');
    const started = await start(env, { invite: invite.token });
    await db
      .update(invites)
      .set({ expiresAt: Date.now() - 1 })
      .where(eq(invites.id, invite.id))
      .run();

    const response = await callback(env, {
      code: 'expired-code',
      state: started.state,
      cookie: started.cookieHeader,
      claims: {
        sub: 'google-sub-expired',
        email: 'expired@example.com',
        email_verified: true,
        nonce: started.nonce,
      },
    });
    expect(response.headers.get('location')).toBe('/login?error=invite_invalid');
  });

  it('rejects state, nonce and expired cookie mismatches generically', async () => {
    jobs = [];
    const env = testEnv();
    const invite = await newInvite(env, 'checks@example.com');
    const started = await start(env, { invite: invite.token });

    stub.issueCode('state-bad', {
      sub: 'google-sub-checks',
      email: 'checks@example.com',
      email_verified: true,
      nonce: started.nonce,
    });
    const badState = await call(env, '/api/v1/auth/google/callback?code=state-bad&state=wrong', {
      headers: { cookie: started.cookieHeader },
    });
    expect(badState.headers.get('location')).toBe('/login?error=oauth_failed');

    const badNonce = await callback(env, {
      code: 'nonce-bad',
      state: started.state,
      cookie: started.cookieHeader,
      claims: {
        sub: 'google-sub-checks',
        email: 'checks@example.com',
        email_verified: true,
        nonce: 'wrong-nonce',
      },
    });
    expect(badNonce.headers.get('location')).toBe('/login?error=oauth_failed');

    const expiredPayload: OAuthState = {
      state: 'expired-state',
      nonce: 'n',
      verifier: 'v',
      exp: Date.now() - 1000,
    };
    const expiredCookie = await signOAuthState(expiredPayload, 'test-cookie-secret');
    stub.issueCode('expired-cookie', {
      sub: 'google-sub-checks',
      email: 'checks@example.com',
      email_verified: true,
      nonce: 'n',
    });
    const expired = await call(
      env,
      '/api/v1/auth/google/callback?code=expired-cookie&state=expired-state',
      { headers: { cookie: `__Host-oauth=${expiredCookie}` } },
    );
    expect(expired.headers.get('location')).toBe('/login?error=oauth_failed');
  });

  it('signs a returning user in by sub and blocks disabled users', async () => {
    jobs = [];
    const env = testEnv();
    const invite = await newInvite(env, 'returning@example.com');
    const started = await start(env, { invite: invite.token });
    await callback(env, {
      code: 'returning-first',
      state: started.state,
      cookie: started.cookieHeader,
      claims: {
        sub: 'google-sub-returning',
        email: 'returning@example.com',
        email_verified: true,
        nonce: started.nonce,
      },
    });

    const second = await start(env);
    const login = await callback(env, {
      code: 'returning-second',
      state: second.state,
      cookie: second.cookieHeader,
      claims: {
        sub: 'google-sub-returning',
        email: 'returning@example.com',
        email_verified: true,
        nonce: second.nonce,
      },
    });
    expect(login.headers.get('location')).toBe('/');

    await db
      .update(users)
      .set({ status: 'disabled' })
      .where(eq(users.email, 'returning@example.com'))
      .run();
    const third = await start(env);
    const blocked = await callback(env, {
      code: 'returning-third',
      state: third.state,
      cookie: third.cookieHeader,
      claims: {
        sub: 'google-sub-returning',
        email: 'returning@example.com',
        email_verified: true,
        nonce: third.nonce,
      },
    });
    expect(blocked.headers.get('location')).toBe('/login?error=no_access');
  });

  it('links an existing active user without an identity (bootstrap admin)', async () => {
    jobs = [];
    const env = testEnv();
    const user = await makeUser(db, { role: 'admin', email: 'bootstrap-admin@example.com' });
    const started = await start(env);

    const response = await callback(env, {
      code: 'link-code',
      state: started.state,
      cookie: started.cookieHeader,
      claims: {
        sub: 'google-sub-bootstrap',
        email: 'bootstrap-admin@example.com',
        email_verified: true,
        nonce: started.nonce,
      },
    });
    expect(response.headers.get('location')).toBe('/');

    const [identity] = await db
      .select()
      .from(oauthIdentities)
      .where(eq(oauthIdentities.userId, user.id));
    expect(identity?.providerSubject).toBe('google-sub-bootstrap');
    const [after] = await db.select().from(users).where(eq(users.id, user.id));
    expect(after?.role).toBe('admin');
  });

  it('uses a generic no_access for unknown accounts', async () => {
    jobs = [];
    const env = testEnv();
    const started = await start(env);
    const response = await callback(env, {
      code: 'unknown-code',
      state: started.state,
      cookie: started.cookieHeader,
      claims: {
        sub: 'google-sub-unknown',
        email: 'nobody@example.com',
        email_verified: true,
        nonce: started.nonce,
      },
    });
    expect(response.headers.get('location')).toBe('/login?error=no_access');
    expect(await db.select().from(users).where(eq(users.email, 'nobody@example.com'))).toHaveLength(
      0,
    );
  });

  it('consumes an invite exactly once under concurrent callbacks', async () => {
    jobs = [];
    const env = testEnv();
    const invite = await newInvite(env, 'race@example.com');
    const started = await start(env, { invite: invite.token });
    const claims = {
      sub: 'google-sub-race',
      email: 'race@example.com',
      email_verified: true,
      nonce: started.nonce,
    };
    stub.issueCode('race-a', claims);
    stub.issueCode('race-b', claims);

    const [first, second] = await Promise.all([
      call(env, `/api/v1/auth/google/callback?code=race-a&state=${started.state}`, {
        headers: { cookie: started.cookieHeader },
      }),
      call(env, `/api/v1/auth/google/callback?code=race-b&state=${started.state}`, {
        headers: { cookie: started.cookieHeader },
      }),
    ]);

    expect([first.status, second.status]).toEqual([302, 302]);
    expect(first.headers.get('location')).toBe('/');
    expect(second.headers.get('location')).toBe('/');

    const created = await db.select().from(users).where(eq(users.email, 'race@example.com'));
    expect(created).toHaveLength(1);
    const identities = await db
      .select()
      .from(oauthIdentities)
      .where(eq(oauthIdentities.providerSubject, 'google-sub-race'));
    expect(identities).toHaveLength(1);
    const [row] = await db.select().from(invites).where(eq(invites.id, invite.id));
    expect(row?.acceptedAt).not.toBeNull();
    expect(row?.acceptedUserId).toBe(created[0]?.id);
  });

  it('never logs authorization codes, emails or tokens', async () => {
    jobs = [];
    const env = testEnv();
    const invite = await newInvite(env, 'quiet@example.com');
    const started = await start(env, { invite: invite.token });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await callback(env, {
      code: 'secret-code-value',
      state: started.state,
      cookie: started.cookieHeader,
      claims: {
        sub: 'google-sub-quiet',
        email: 'quiet@example.com',
        email_verified: true,
        nonce: started.nonce,
      },
    });

    const logged = [...log.mock.calls, ...error.mock.calls].flat().join(' ');
    expect(logged).not.toContain('secret-code-value');
    expect(logged).not.toContain('quiet@example.com');
    expect(logged).not.toContain(invite.token);
    log.mockRestore();
    error.mockRestore();
  });
});
