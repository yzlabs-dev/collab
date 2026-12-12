import { z } from 'zod';
import type { ChannelDO } from './do/ChannelDO';
import type { UserDO } from './do/UserDO';
import type { AuthSession, AuthUser } from './services/sessions';

/**
 * Cloudflare bindings and configuration variables. Binding names are fixed by
 * `docs/ARCHITECTURE.md` §5.
 *
 * Secrets are optional at the type level because each one becomes mandatory
 * when its feature lands; `getConfig` validates shape and defaults, and
 * production deployments must provide every secret listed in
 * `.dev.vars.example`.
 */
export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  KV: KVNamespace;
  ASSETS: Fetcher;
  CHANNEL_DO: DurableObjectNamespace<ChannelDO>;
  USER_DO: DurableObjectNamespace<UserDO>;
  Q_EVENTS: Queue;
  Q_PUSH: Queue;
  Q_EMAIL: Queue;

  APP_ORIGIN: string;
  APP_NAME?: string;
  ENVIRONMENT?: string;
  RATE_LIMIT_BYPASS?: string;
  BOOTSTRAP_ADMIN_EMAIL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  COOKIE_SIGNING_SECRET?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_REPLY_TO?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  ESCALATION_DELAY_MINUTES?: string;
  GOOGLE_OAUTH_BASE_URL?: string;
  GOOGLE_JWKS_URL?: string;
}

export const ConfigSchema = z.object({
  APP_ORIGIN: z.url(),
  APP_NAME: z.string().min(1).default('collab'),
  ENVIRONMENT: z.enum(['development', 'test', 'production']).default('development'),
  BOOTSTRAP_ADMIN_EMAIL: z.email().optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  COOKIE_SIGNING_SECRET: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  EMAIL_FROM: z.email().optional(),
  EMAIL_REPLY_TO: z.email().optional(),
  VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  VAPID_PRIVATE_KEY: z.string().min(1).optional(),
  VAPID_SUBJECT: z.string().min(1).optional(),
  ESCALATION_DELAY_MINUTES: z.coerce.number().int().min(1).max(1440).default(10),
  GOOGLE_OAUTH_BASE_URL: z.url().optional(),
  GOOGLE_JWKS_URL: z.url().optional(),
});

export type AppConfig = z.infer<typeof ConfigSchema>;

/** Hono bindings and context variables. */
export type AppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    config: AppConfig;
    user: AuthUser;
    session: AuthSession;
  };
};

/**
 * Validates configuration once per request. Workers have no startup hook, so
 * failing here makes a misconfigured deployment fail fast and visibly.
 */
export function getConfig(env: Env): AppConfig {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid environment configuration: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}
