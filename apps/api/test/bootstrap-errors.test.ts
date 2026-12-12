import { env } from 'cloudflare:test';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import { channels, users } from '../src/db/schema';
import { auth } from '../src/middleware/auth';
import { resolveConfig } from '../src/middleware/config';
import { errorHandler } from '../src/middleware/error-handler';
import { BootstrapError, ensureBootstrap } from '../src/services/bootstrap';
import type { AppEnv, Env } from '../src/env';

const bindings = env as unknown as Env;
const d1 = bindings.DB;
const db = createDb(d1);

function authApp() {
  const app = new Hono<AppEnv>();
  app.use('*', resolveConfig());
  app.get('/api/me', auth(), (c) => c.json({ id: c.var.user.id }));
  app.onError(errorHandler);
  return app;
}

const app = authApp();

describe('bootstrap configuration errors', () => {
  it('fails clearly when BOOTSTRAP_ADMIN_EMAIL is missing on an empty DB', async () => {
    await expect(ensureBootstrap({ DB: d1, BOOTSTRAP_ADMIN_EMAIL: '' })).rejects.toThrow(
      /BOOTSTRAP_ADMIN_EMAIL is required/,
    );
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it('fails clearly on an invalid email', async () => {
    const failure = ensureBootstrap({ DB: d1, BOOTSTRAP_ADMIN_EMAIL: 'not-an-email' });
    await expect(failure).rejects.toBeInstanceOf(BootstrapError);
    await expect(failure).rejects.toThrow(/Invalid BOOTSTRAP_ADMIN_EMAIL/);
    expect(await db.select().from(users)).toHaveLength(0);
  });

  it('surfaces the error on an auth route instead of crashing', async () => {
    const response = await app.request(
      'https://app.example/api/me',
      {},
      { ...bindings, BOOTSTRAP_ADMIN_EMAIL: '' },
    );
    expect(response.status).toBe(500);
    expect((await response.json()) as { error: { code: string } }).toMatchObject({
      error: { code: 'internal' },
    });
  });

  it('recovers once a valid email is configured', async () => {
    await ensureBootstrap({ DB: d1, BOOTSTRAP_ADMIN_EMAIL: 'admin@example.com' });
    expect(await db.select().from(users)).toHaveLength(1);
    expect(await db.select().from(channels)).toHaveLength(1);
  });
});
