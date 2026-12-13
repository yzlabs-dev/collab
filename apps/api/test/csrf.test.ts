import { env } from 'cloudflare:test';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { app as productionApp } from '../src/app';
import { csrf } from '../src/middleware/csrf';
import { errorHandler } from '../src/middleware/error-handler';
import { resolveConfig } from '../src/middleware/config';
import type { AppEnv, Env } from '../src/env';

const bindings = { ...(env as unknown as Env), APP_ORIGIN: 'https://app.example' };
const origin = 'https://app.example';
const context = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

function csrfApp() {
  const app = new Hono<AppEnv>();
  app.use('*', resolveConfig());
  app.use('/api/*', csrf());
  app.all('/api/mutate', (c) => c.json({ ok: true }));
  app.onError(errorHandler);
  return app;
}

const app = csrfApp();

describe('CSRF middleware', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    it(`rejects ${method} without X-Requested-With`, async () => {
      const response = await app.request(
        `${origin}/api/mutate`,
        { method, headers: { origin } },
        bindings,
      );
      expect(response.status).toBe(403);
    });
  }

  it('rejects a foreign Origin even with the header', async () => {
    const response = await app.request(
      `${origin}/api/mutate`,
      {
        method: 'POST',
        headers: { 'x-requested-with': 'collab', origin: 'https://evil.example' },
      },
      bindings,
    );
    expect(response.status).toBe(403);
  });

  it('rejects when neither Origin nor Referer is present', async () => {
    const response = await app.request(
      `${origin}/api/mutate`,
      { method: 'POST', headers: { 'x-requested-with': 'collab' } },
      bindings,
    );
    expect(response.status).toBe(403);
  });

  it('accepts a same-origin Origin', async () => {
    const response = await app.request(
      `${origin}/api/mutate`,
      {
        method: 'POST',
        headers: { 'x-requested-with': 'collab', origin },
      },
      bindings,
    );
    expect(response.status).toBe(200);
  });

  it('accepts an Origin matching the host the request arrived on', async () => {
    const response = await app.request(
      'http://localhost:5173/api/mutate',
      {
        method: 'POST',
        headers: { 'x-requested-with': 'collab', origin: 'http://localhost:5173' },
      },
      bindings,
    );
    expect(response.status).toBe(200);
  });

  it('still rejects a foreign Origin on a proxied host', async () => {
    const response = await app.request(
      'http://localhost:5173/api/mutate',
      {
        method: 'POST',
        headers: { 'x-requested-with': 'collab', origin: 'https://evil.example' },
      },
      bindings,
    );
    expect(response.status).toBe(403);
  });

  it('falls back to a same-origin Referer only when Origin is absent', async () => {
    const accepted = await app.request(
      `${origin}/api/mutate`,
      {
        method: 'PATCH',
        headers: { 'x-requested-with': 'collab', referer: `${origin}/projects/abc` },
      },
      bindings,
    );
    expect(accepted.status).toBe(200);

    const rejected = await app.request(
      `${origin}/api/mutate`,
      {
        method: 'PATCH',
        headers: { 'x-requested-with': 'collab', referer: 'https://evil.example/x' },
      },
      bindings,
    );
    expect(rejected.status).toBe(403);
  });

  it('exempts safe methods', async () => {
    const response = await app.request(`${origin}/api/mutate`, { method: 'GET' }, bindings);
    expect(response.status).toBe(200);
  });

  it('is wired into the real app before routing', async () => {
    const response = await productionApp.fetch(
      new Request(`${origin}/api/v1/nope`, { method: 'POST' }),
      bindings,
      context,
    );
    expect(response.status).toBe(403);
    expect((await response.json()) as { error: { code: string } }).toMatchObject({
      error: { code: 'forbidden' },
    });
  });
});
