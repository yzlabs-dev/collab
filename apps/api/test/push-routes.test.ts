import { createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { pushSubscriptions, type UserRow } from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const baseBindings = env as unknown as Env;
const withVapid = {
  ...baseBindings,
  VAPID_PUBLIC_KEY:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  VAPID_PRIVATE_KEY: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  VAPID_SUBJECT: 'mailto:push@example.com',
} as Env;
const withoutVapid = {
  ...baseBindings,
  VAPID_PUBLIC_KEY: undefined,
  VAPID_PRIVATE_KEY: undefined,
  VAPID_SUBJECT: undefined,
} as Env;
const db = createDb(baseBindings.DB);
const origin = 'http://localhost:8787';
const ids = createIdGenerator();
const CSRF = { origin, 'x-requested-with': 'collab' };

const P256DH =
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const AUTH = 'BTBZMqHH6r4Tts7J_aSIgg';

let run = 0;

interface Actor {
  user: UserRow;
  sessionId: string;
  cookie: string;
}

async function actor(role: 'admin' | 'member' = 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `push-routes-${role}-${Date.now()}-${run}@example.com`,
    role,
    name: `Push Routes ${run}`,
  });
  const { token, session } = await createSession(db, user, new Request(origin));
  return { user, sessionId: session.id, cookie: `session=${token}` };
}

async function call(
  user: Actor | null,
  path: string,
  init: RequestInit = {},
  bindings: Env = withVapid,
): Promise<Response> {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...CSRF,
        ...(user ? { cookie: user.cookie } : {}),
        ...(init.headers ?? {}),
      },
    }),
    { ...bindings, RATE_LIMIT_BYPASS: 'false' },
    {
      waitUntil: () => {},
      passThroughOnException: () => {},
    } as unknown as ExecutionContext,
  );
}

function subscriptionBody(endpoint = `https://push.example.net/send/${ids.ulid()}`) {
  return { endpoint, keys: { p256dh: P256DH, auth: AUTH }, userAgent: 'Test Browser' };
}

async function subscriptionsFor(userId: string) {
  return db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)).all();
}

describe('push routes', () => {
  it('serves the VAPID public key without authentication', async () => {
    const response = await call(null, '/push/vapid-public-key');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      publicKey:
        'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
    });
  });

  it('returns 404 for the VAPID key when push is not configured', async () => {
    const response = await call(null, '/push/vapid-public-key', {}, withoutVapid);
    expect(response.status).toBe(404);
  });

  it('upserts by endpoint, links the current session and re-enables the row', async () => {
    const owner = await actor();
    const endpoint = `https://push.example.net/send/${ids.ulid()}`;
    const body = { ...subscriptionBody(endpoint), userAgent: 'First Browser' };

    const first = await call(owner, '/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    expect(first.status).toBe(200);
    const { id } = (await first.json()) as { id: string };

    const [stored] = await subscriptionsFor(owner.user.id);
    expect(stored).toMatchObject({
      id,
      userId: owner.user.id,
      sessionId: owner.sessionId,
      endpoint,
      userAgent: 'First Browser',
      failureCount: 0,
      disabledAt: null,
    });

    await db
      .update(pushSubscriptions)
      .set({ disabledAt: Date.now(), failureCount: 4 })
      .where(eq(pushSubscriptions.id, id))
      .run();

    const secondSession = await createSession(db, owner.user, new Request(origin));
    const second = await call(
      { ...owner, cookie: `session=${secondSession.token}` },
      '/push/subscriptions',
      { method: 'POST', body: JSON.stringify({ ...body, userAgent: 'Second Browser' }) },
    );
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ id });

    const rows = await subscriptionsFor(owner.user.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id,
      sessionId: secondSession.session.id,
      userAgent: 'Second Browser',
      failureCount: 0,
      disabledAt: null,
    });
  });

  it('does not let another user claim an existing endpoint', async () => {
    const owner = await actor();
    const other = await actor();
    const endpoint = `https://push.example.net/send/${ids.ulid()}`;
    expect(
      (
        await call(owner, '/push/subscriptions', {
          method: 'POST',
          body: JSON.stringify(subscriptionBody(endpoint)),
        })
      ).status,
    ).toBe(200);

    const claim = await call(other, '/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(subscriptionBody(endpoint)),
    });
    expect(claim.status).toBe(404);

    const rows = await subscriptionsFor(owner.user.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(owner.user.id);
  });

  it('reassigns an endpoint that the previous user left disabled', async () => {
    const previous = await actor();
    const current = await actor();
    const endpoint = `https://push.example.net/send/${ids.ulid()}`;
    const created = await call(previous, '/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(subscriptionBody(endpoint)),
    });
    const { id } = (await created.json()) as { id: string };
    await db
      .update(pushSubscriptions)
      .set({ disabledAt: Date.now() })
      .where(eq(pushSubscriptions.id, id))
      .run();

    const claimed = await call(current, '/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(subscriptionBody(endpoint)),
    });
    expect(claimed.status).toBe(200);
    expect(await claimed.json()).toEqual({ id });
    expect(await subscriptionsFor(previous.user.id)).toHaveLength(0);
    const [row] = await subscriptionsFor(current.user.id);
    expect(row).toMatchObject({ id, sessionId: current.sessionId, disabledAt: null });
  });

  it('rejects malformed subscription keys with 422', async () => {
    const owner = await actor();
    const badAuth = await call(owner, '/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: `https://push.example.net/send/${ids.ulid()}`,
        keys: { p256dh: P256DH, auth: 'AAAA' },
      }),
    });
    expect(badAuth.status).toBe(422);

    const badPoint = await call(owner, '/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify({
        endpoint: `https://push.example.net/send/${ids.ulid()}`,
        keys: { p256dh: 'AAAA', auth: AUTH },
      }),
    });
    expect(badPoint.status).toBe(422);
    expect(await subscriptionsFor(owner.user.id)).toHaveLength(0);
  });

  it('deletes only the caller’s own subscription', async () => {
    const owner = await actor();
    const other = await actor();
    const created = await call(owner, '/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(subscriptionBody()),
    });
    const { id } = (await created.json()) as { id: string };

    expect((await call(other, `/push/subscriptions/${id}`, { method: 'DELETE' })).status).toBe(404);
    expect(await subscriptionsFor(owner.user.id)).toHaveLength(1);

    expect((await call(owner, `/push/subscriptions/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await subscriptionsFor(owner.user.id)).toHaveLength(0);
  });

  it('lists the caller’s active subscriptions without endpoints or keys', async () => {
    const owner = await actor();
    const other = await actor();
    await call(owner, '/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(subscriptionBody()),
    });

    const response = await call(owner, '/push/subscriptions');
    expect(response.status).toBe(200);
    const list = (await response.json()) as Array<Record<string, unknown>>;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      userAgent: 'Test Browser',
      deviceLabel: 'Browser',
      current: true,
    });
    expect(list[0]).not.toHaveProperty('endpoint');
    expect(list[0]).not.toHaveProperty('p256dh');
    expect(list[0]).not.toHaveProperty('auth');

    expect(await (await call(other, '/push/subscriptions')).json()).toEqual([]);
  });

  it('rate limits POST /push/test per user', async () => {
    const owner = await actor();
    for (let request = 0; request < 5; request += 1) {
      const response = await call(owner, '/push/test', { method: 'POST', body: '{}' });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ sent: 0 });
    }
    const limited = await call(owner, '/push/test', { method: 'POST', body: '{}' });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });

  it('disables subscriptions bound to a revoked session', async () => {
    const owner = await actor();
    const endpoint = `https://push.example.net/send/${ids.ulid()}`;
    expect(
      (
        await call(owner, '/push/subscriptions', {
          method: 'POST',
          body: JSON.stringify(subscriptionBody(endpoint)),
        })
      ).status,
    ).toBe(200);

    const revoked = await call(owner, `/me/sessions/${owner.sessionId}`, { method: 'DELETE' });
    expect(revoked.status).toBe(204);

    const [stored] = await subscriptionsFor(owner.user.id);
    expect(stored?.disabledAt).not.toBeNull();
  });

  it('disables all subscriptions when a user is disabled', async () => {
    const admin = await actor('admin');
    const target = await actor();
    expect(
      (
        await call(target, '/push/subscriptions', {
          method: 'POST',
          body: JSON.stringify(subscriptionBody()),
        })
      ).status,
    ).toBe(200);

    const disabled = await call(admin, `/admin/users/${target.user.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'disabled' }),
    });
    expect(disabled.status).toBe(200);

    const rows = await subscriptionsFor(target.user.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.disabledAt).not.toBeNull();
  });
});
