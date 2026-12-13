import type { AppErrorShape } from '@collab/shared';
import { env } from 'cloudflare:test';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { app as productionApp } from '../src/app';
import type { AppEnv, Env } from '../src/env';
import { errorHandler } from '../src/middleware/error-handler';
import {
  rateLimit,
  rateLimits,
  rateLimitPresets,
  type RateLimitPreset,
  type RateLimitStore,
} from '../src/middleware/rateLimit';
import type { AuthUser } from '../src/services/sessions';

const bindings = env as unknown as Env;
const origin = 'https://app.example';

/** Deterministic in-memory stand-in for KV; window keys make TTLs irrelevant. */
function memoryStore(): RateLimitStore {
  const values = new Map<string, string>();
  return {
    async get(key) {
      return values.get(key) ?? null;
    },
    async put(key, value) {
      values.set(key, value);
    },
  };
}

interface HarnessOptions {
  preset: RateLimitPreset;
  clock: () => number;
  store: RateLimitStore;
  /** When true, `x-user` seeds `c.var.user` before the limiter runs. */
  userHeader?: boolean;
}

function harness({ preset, clock, store, userHeader = false }: HarnessOptions): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  if (userHeader) {
    app.use('*', async (c, next) => {
      const id = c.req.header('x-user');
      if (id) {
        c.set('user', { id } as AuthUser);
      }
      await next();
    });
  }
  app.use('*', rateLimit(preset, { clock, store: () => store }));
  app.get('/', (c) => c.json({ ok: true }));
  app.onError(errorHandler);
  return app;
}

function hit(app: Hono<AppEnv>, headers: Record<string, string> = {}) {
  return app.request(`${origin}/`, { headers }, {} as Env);
}

describe('rate limit presets', () => {
  it('matches the limits table', () => {
    expect(rateLimitPresets.auth).toMatchObject({ limit: 20, windowMs: 60_000, by: 'ip' });
    expect(rateLimitPresets.invite).toMatchObject({ limit: 20, windowMs: 60_000, by: 'ip' });
    expect(rateLimitPresets.adminInvite).toMatchObject({
      limit: 20,
      windowMs: 3_600_000,
      by: 'user',
    });
    expect(rateLimitPresets.messages).toMatchObject({ limit: 10, windowMs: 10_000, by: 'user' });
    expect(rateLimitPresets.upload).toMatchObject({ limit: 30, windowMs: 3_600_000, by: 'user' });
    expect(rateLimitPresets.default).toMatchObject({
      limit: 300,
      windowMs: 60_000,
      by: 'user-or-ip',
    });
  });

  it('exports ready-to-use middleware for every preset', () => {
    expect(Object.keys(rateLimits).sort()).toEqual([
      'adminInvite',
      'auth',
      'default',
      'invite',
      'messages',
      'upload',
    ]);
  });
});

describe('fixed window limits', () => {
  it('returns 429 with Retry-After on the 21st request from one IP', async () => {
    let now = 0;
    const app = harness({
      preset: rateLimitPresets.auth,
      clock: () => now,
      store: memoryStore(),
    });
    const headers = { 'cf-connecting-ip': '203.0.113.7' };

    for (let i = 0; i < 20; i += 1) {
      expect((await hit(app, headers)).status).toBe(200);
    }

    const limited = await hit(app, headers);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');
    expect(((await limited.json()) as AppErrorShape).error).toMatchObject({
      code: 'rate_limited',
      details: { retryAfter: 60 },
    });

    // A different IP has its own bucket.
    expect((await hit(app, { 'cf-connecting-ip': '203.0.113.8' })).status).toBe(200);

    // The next fixed window starts fresh.
    now = 60_000;
    expect((await hit(app, headers)).status).toBe(200);
  });

  it('counts down Retry-After as the window elapses', async () => {
    const now = 59_000;
    const app = harness({
      preset: rateLimitPresets.auth,
      clock: () => now,
      store: memoryStore(),
    });
    const headers = { 'cf-connecting-ip': '203.0.113.9' };
    for (let i = 0; i < 20; i += 1) {
      expect((await hit(app, headers)).status).toBe(200);
    }
    const limited = await hit(app, headers);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('1');
  });
});

describe('user keying', () => {
  it('gives every authenticated user an independent default bucket', async () => {
    const app = harness({
      preset: rateLimitPresets.default,
      clock: () => 0,
      store: memoryStore(),
      userHeader: true,
    });

    for (let i = 0; i < 300; i += 1) {
      expect((await hit(app, { 'x-user': 'user-a' })).status).toBe(200);
    }
    expect((await hit(app, { 'x-user': 'user-a' })).status).toBe(429);

    // Same IP, different user: unaffected.
    expect(
      (await hit(app, { 'x-user': 'user-b', 'cf-connecting-ip': '198.51.100.1' })).status,
    ).toBe(200);
    // Unauthenticated traffic is keyed by IP, not by the exhausted user.
    expect((await hit(app, { 'cf-connecting-ip': '198.51.100.1' })).status).toBe(200);
  });

  it('limits admin invites per admin', async () => {
    const app = harness({
      preset: rateLimitPresets.adminInvite,
      clock: () => 0,
      store: memoryStore(),
      userHeader: true,
    });

    for (let i = 0; i < 20; i += 1) {
      expect((await hit(app, { 'x-user': 'admin-a' })).status).toBe(200);
    }
    const limited = await hit(app, { 'x-user': 'admin-a' });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('3600');

    expect((await hit(app, { 'x-user': 'admin-b' })).status).toBe(200);
  });
});

describe('route wiring', () => {
  it('rate limits GET /auth/google/start by client IP', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    try {
      const request = () =>
        productionApp.request(
          `${origin}/api/v1/auth/google/start`,
          { headers: { 'cf-connecting-ip': '203.0.113.21' } },
          { ...bindings, RATE_LIMIT_BYPASS: 'false' },
        );

      for (let i = 0; i < 20; i += 1) {
        expect((await request()).status).toBe(302);
      }

      const limited = await request();
      expect(limited.status).toBe(429);
      expect(limited.headers.get('retry-after')).toBe('60');
      expect(((await limited.json()) as AppErrorShape).error.code).toBe('rate_limited');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('store failures', () => {
  // KV allows one write per second per key; a page load increments the same
  // user bucket from several parallel requests, so the client throws. The
  // limiter must not turn that into a 500.
  it('fails open when the store rejects a write', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store: RateLimitStore = {
      async get() {
        return null;
      },
      async put() {
        throw new Error('KV PUT failed: 429 Too Many Requests');
      },
    };
    const app = harness({
      preset: rateLimitPresets.default,
      clock: () => 0,
      store,
      userHeader: true,
    });

    for (let i = 0; i < 5; i += 1) {
      expect((await hit(app, { 'x-user': 'user-a' })).status).toBe(200);
    }
    vi.restoreAllMocks();
  });

  it('fails open when the store rejects a read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store: RateLimitStore = {
      async get() {
        throw new Error('KV GET failed');
      },
      async put() {},
    };
    const app = harness({ preset: rateLimitPresets.auth, clock: () => 0, store });

    expect((await hit(app, { 'cf-connecting-ip': '203.0.113.9' })).status).toBe(200);
    vi.restoreAllMocks();
  });
});
