import { AppError } from '@collab/shared';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv, Env } from '../env';

/**
 * Fixed-window rate limiter backed by the existing `KV` binding.
 *
 * Why KV instead of Cloudflare's Workers rate limiting binding (checked
 * 2026-12: the binding is GA, configured as `ratelimits` in `wrangler.jsonc`):
 * - the binding only supports fixed periods of 10 or 60 seconds, but this
 *   table needs one-hour buckets for admin invites and uploads; KV window keys
 *   express arbitrary windows;
 * - the binding counts per Cloudflare location, so a limit is not global; KV
 *   is one namespace shared by all locations;
 * - KV is already provisioned for this project (`docs/ARCHITECTURE.md` §2) and
 *   is emulated by `wrangler dev` and Vitest, so no extra binding is needed.
 *
 * KV is eventually consistent, so counts are approximate under concurrent
 * bursts (a few requests can slip through), as are the binding's counts. That
 * is acceptable for abuse mitigation in a single-tenant 3–10 person workspace.
 * The durable alternative is DO-backed counters if exact enforcement is ever
 * required.
 *
 * Window keys include the window start, so a stale value can never leak into
 * the next window even when KV keeps it until its TTL (KV's minimum
 * `expirationTtl` is 60 seconds, longer than the 10-second message window).
 */

/** Minimal KV surface used by the limiter; injectable for tests. */
export interface RateLimitStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface RateLimitPreset {
  /** Stable bucket name used in KV keys and options. */
  readonly name: string;
  /** Requests allowed per fixed window. */
  readonly limit: number;
  /** Window length in milliseconds. */
  readonly windowMs: number;
  /** Keying strategy: IP only, authenticated user, or user falling back to IP. */
  readonly by: 'ip' | 'user' | 'user-or-ip';
}

/**
 * Limits from `docs/AUTH_AND_PERMISSIONS.md` §10. Import these from future
 * routes and wrap them with {@link rateLimit}; `rateLimits` below already does.
 */
export const rateLimitPresets = {
  /** `GET /auth/google/start`, `GET /auth/google/callback`, invite check. */
  auth: { name: 'auth', limit: 20, windowMs: 60_000, by: 'ip' },
  /** `GET /auth/invites/:token` (public invite link validation). */
  invite: { name: 'invite', limit: 20, windowMs: 60_000, by: 'ip' },
  /** `POST /admin/invites` and resend, per admin. */
  adminInvite: { name: 'admin-invite', limit: 20, windowMs: 3_600_000, by: 'user' },
  /** REST and WebSocket message sends, per user. */
  messages: { name: 'messages', limit: 10, windowMs: 10_000, by: 'user' },
  /** `POST /files` and `POST /documents`, per user. */
  upload: { name: 'upload', limit: 30, windowMs: 3_600_000, by: 'user' },
  /** Everything else, per authenticated user or IP. */
  default: { name: 'default', limit: 300, windowMs: 60_000, by: 'user-or-ip' },
} as const satisfies Record<string, RateLimitPreset>;

export type RateLimitName = keyof typeof rateLimitPresets;

export interface RateLimitOptions {
  /** Injectable clock for window-boundary tests. */
  clock?: () => number;
  /** Injectable store factory; defaults to the request's `KV` binding. */
  store?: (env: Env) => RateLimitStore;
}

/**
 * Bucket identifier for a preset: authenticated user when allowed, else the
 * platform client IP (`local` covers `wrangler dev` and unit tests).
 */
export function rateLimitIdentifier(preset: RateLimitPreset, c: Context<AppEnv>): string {
  if (preset.by !== 'ip') {
    const user = c.var.user;
    if (user) {
      return `user:${user.id}`;
    }
  }
  return `ip:${c.req.header('cf-connecting-ip') ?? 'local'}`;
}

/** Set once per isolate; see the catch in `consumeRateLimit`. */
let warnedStoreFailure = false;

export interface RateLimitDecision {
  allowed: boolean;
  retryAfter: number;
}

/**
 * Consumes one unit from the preset's fixed window. Shared by the Hono
 * middleware and by `ChannelDO`, so REST and WebSocket sends count against the
 * same per-user bucket.
 */
export async function consumeRateLimit(
  store: RateLimitStore,
  preset: RateLimitPreset,
  identifier: string,
  now = Date.now(),
): Promise<RateLimitDecision> {
  const windowStart = Math.floor(now / preset.windowMs) * preset.windowMs;
  const windowEnd = windowStart + preset.windowMs;
  const retryAfter = Math.max(1, Math.ceil((windowEnd - now) / 1000));
  const key = `rate-limit:${preset.name}:${identifier}:${windowStart}`;

  // KV rejects a second write to one key within a second, and a page load
  // fires several authenticated requests in parallel on the same bucket, so
  // the client throws `KV PUT failed: 429`. Abuse mitigation must never take
  // the app down: count what the store allows, allow the rest, and warn once
  // per isolate so a burst cannot flood the logs.
  try {
    const stored = await store.get(key);
    const current = stored === null ? 0 : Number.parseInt(stored, 10);
    const count = Number.isNaN(current) ? 0 : current;

    if (count >= preset.limit) {
      return { allowed: false, retryAfter };
    }

    await store.put(key, String(count + 1), {
      // KV requires expirationTtl >= 60 seconds.
      expirationTtl: Math.max(60, retryAfter),
    });
  } catch (cause) {
    if (!warnedStoreFailure) {
      warnedStoreFailure = true;
      // No identifier: it can be a user id.
      console.warn('rate limit store unavailable; allowing requests', {
        preset: preset.name,
        reason: cause instanceof Error ? cause.message : 'unknown',
      });
    }
  }
  return { allowed: true, retryAfter };
}

/**
 * Builds the middleware for one preset. Counters are stored per window in KV
 * with a TTL; exceeding the limit throws `rate_limited` and sets `Retry-After`.
 */
export function rateLimit(
  preset: RateLimitPreset,
  options: RateLimitOptions = {},
): MiddlewareHandler<AppEnv> {
  const clock = options.clock ?? (() => Date.now());
  const storeFor = options.store ?? ((env: Env) => env.KV);

  return async (c, next) => {
    // Local development reuses one admin across every page and E2E journey;
    // enforcing the production bucket there only makes the harness flaky.
    // Production and test environments keep the real limits.
    if (
      c.env.ENVIRONMENT === 'development' &&
      c.env.RATE_LIMIT_BYPASS === 'true' &&
      !options.store
    ) {
      return next();
    }
    const decision = await consumeRateLimit(
      storeFor(c.env),
      preset,
      rateLimitIdentifier(preset, c),
      clock(),
    );
    if (!decision.allowed) {
      c.header('Retry-After', String(decision.retryAfter));
      throw new AppError('rate_limited', undefined, { retryAfter: decision.retryAfter });
    }
    await next();
  };
}

/**
 * Ready-to-use middleware for the limits table. Apply `rateLimits.default`
 * inside `auth()` (after the user is set) and the stricter presets on their
 * route groups.
 */
export const rateLimits = {
  auth: rateLimit(rateLimitPresets.auth),
  invite: rateLimit(rateLimitPresets.invite),
  adminInvite: rateLimit(rateLimitPresets.adminInvite),
  messages: rateLimit(rateLimitPresets.messages),
  upload: rateLimit(rateLimitPresets.upload),
  default: rateLimit(rateLimitPresets.default),
} as const;
