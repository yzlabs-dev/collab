import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { createDb } from '../../src/db/client';
import type { Env } from '../../src/env';
import { createSession } from '../../src/services/sessions';
import { makeUser } from '../factories/users';

const db = createDb((env as unknown as Env).DB);
const origin = 'http://localhost:8787';
const bindings = env as unknown as Env;
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

async function actor(role: 'admin' | 'member') {
  const user = await makeUser(db, {
    email: `todo-perm-${role}-${Date.now()}-${Math.random()}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { user, cookie: `session=${token}` };
}

function call(cookie: string | null, path: string, init: RequestInit = {}) {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        ...(cookie ? { cookie, 'x-requested-with': 'collab' } : {}),
        ...(init.headers ?? {}),
      },
    }),
    bindings,
    ctx,
  );
}

describe('todo permissions', () => {
  it('is owner-only for every verb, admins included', async () => {
    const owner = await actor('member');
    const other = await actor('member');
    const admin = await actor('admin');

    const created = await call(owner.cookie, '/todos', {
      method: 'POST',
      body: JSON.stringify({ text: 'Mine' }),
    });
    expect(created.status).toBe(201);
    const todo = (await created.json()) as { id: string };

    expect((await call(null, '/todos')).status).toBe(401);
    expect(
      (
        await call(null, '/todos', {
          method: 'POST',
          body: '{}',
          headers: { 'x-requested-with': 'collab' },
        })
      ).status,
    ).toBe(401);

    for (const reader of [other, admin]) {
      expect((await (await call(reader.cookie, '/todos')).json()) as { items: unknown[] }).toEqual({
        items: [],
      });
      expect(
        (
          await call(reader.cookie, `/todos/${todo.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ text: 'Nope' }),
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await call(reader.cookie, `/todos/${todo.id}/move`, {
            method: 'POST',
            body: JSON.stringify({ afterId: null }),
          })
        ).status,
      ).toBe(404);
      expect((await call(reader.cookie, `/todos/${todo.id}`, { method: 'DELETE' })).status).toBe(
        404,
      );
    }
  });
});
