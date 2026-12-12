import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { createDb } from '../../src/db/client';
import type { Env } from '../../src/env';
import { createSession } from '../../src/services/sessions';
import { makeUser } from '../factories/users';

const db = createDb((env as unknown as Env).DB);
const origin = 'http://localhost:8787';
const bindings = {
  ...env,
  Q_EVENTS: { sendBatch: async () => {} },
};
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

type Actor = { id: string; cookie: string | null };

let run = 0;

async function makeActor(role: 'admin' | 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `perm-calendar-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, cookie: `session=${token}` };
}

const anon: Actor = { id: '', cookie: null };

async function call(actor: Actor, path: string, init: RequestInit = {}) {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        'x-requested-with': 'collab',
        ...(actor.cookie ? { cookie: actor.cookie } : {}),
        ...(init.headers ?? {}),
      },
    }),
    bindings as unknown as Env,
    ctx,
  );
}

type Event = { id: string; version: number; status: string; attendees: { id: string }[] };

async function createEvent(actor: Actor, body: Record<string, unknown>): Promise<Event> {
  const response = await call(actor, '/calendar/events', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as Event;
}

const STARTS = Date.UTC(2026, 6, 10, 9);
const ENDS = Date.UTC(2026, 6, 10, 10);

describe('calendar permission matrix', () => {
  it('matches the documented read, edit, cancel, delete and respond outcomes', async () => {
    const admin = await makeActor('admin');
    const author = await makeActor('member');
    const member = await makeActor('member');
    const outsider = await makeActor('member');

    const projectResponse = await call(admin, '/projects', {
      method: 'POST',
      body: JSON.stringify({
        name: `Calendar permissions ${Date.now()}`,
        memberIds: [author.id, member.id],
      }),
    });
    expect(projectResponse.status).toBe(201);
    const project = (await projectResponse.json()) as { id: string };

    const publicEvent = await createEvent(author, {
      projectId: project.id,
      title: 'Public event',
      startsAt: STARTS,
      endsAt: ENDS,
      attendeeIds: [member.id],
    });
    const privateEvent = await createEvent(author, {
      projectId: project.id,
      title: 'Private event',
      visibility: 'private',
      startsAt: STARTS,
      endsAt: ENDS,
    });
    const personalEvent = await createEvent(author, {
      title: 'Personal event',
      startsAt: STARTS,
      endsAt: ENDS,
    });

    const readers: [string, Actor, { public: number; private: number; personal: number }][] = [
      ['admin', admin, { public: 200, private: 404, personal: 404 }],
      ['author', author, { public: 200, private: 200, personal: 200 }],
      ['member', member, { public: 200, private: 404, personal: 404 }],
      ['outsider', outsider, { public: 404, private: 404, personal: 404 }],
      ['anon', anon, { public: 401, private: 401, personal: 401 }],
    ];

    for (const [name, actor, expected] of readers) {
      expect(
        (await call(actor, `/calendar/events/${publicEvent.id}`)).status,
        `${name} public read`,
      ).toBe(expected.public);
      expect(
        (await call(actor, `/calendar/events/${privateEvent.id}`)).status,
        `${name} private read`,
      ).toBe(expected.private);
      expect(
        (await call(actor, `/calendar/events/${personalEvent.id}`)).status,
        `${name} personal read`,
      ).toBe(expected.personal);
    }

    // Edit: creator or admin for public project events; private/personal creator only.
    const editExpected: Record<string, number> = {
      admin: 200,
      author: 200,
      member: 403,
      outsider: 404,
      anon: 401,
    };
    for (const [name, actor] of [
      ['admin', admin],
      ['author', author],
      ['member', member],
      ['outsider', outsider],
      ['anon', anon],
    ] as [string, Actor][]) {
      const fresh = await createEvent(author, {
        projectId: project.id,
        title: `${name} edit fixture`,
        startsAt: STARTS,
        endsAt: ENDS,
      });
      expect(
        (
          await call(actor, `/calendar/events/${fresh.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ version: 1, title: `${name} edited` }),
          })
        ).status,
        `${name} public edit`,
      ).toBe(editExpected[name]);
    }

    for (const [name, actor] of readers) {
      const target = name === 'admin' || name === 'member' ? privateEvent : personalEvent;
      expect(
        (
          await call(actor, `/calendar/events/${target.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ version: 1, title: `${name} scoped edit` }),
          })
        ).status,
        `${name} ${target === privateEvent ? 'private' : 'personal'} edit`,
      ).toBe(name === 'author' ? 200 : name === 'anon' ? 401 : 404);
    }

    // Cancel: creator or admin for public events; never other project members.
    for (const [name, actor, expected] of [
      ['admin', admin, 200],
      ['author', author, 200],
      ['member', member, 403],
      ['outsider', outsider, 404],
      ['anon', anon, 401],
    ] as [string, Actor, number][]) {
      const fresh = await createEvent(author, {
        projectId: project.id,
        title: `${name} cancel fixture`,
        startsAt: STARTS,
        endsAt: ENDS,
      });
      const response = await call(actor, `/calendar/events/${fresh.id}/cancel`, {
        method: 'POST',
      });
      expect(response.status, `${name} cancel`).toBe(expected);
      if (response.status === 200) {
        expect(((await response.json()) as Event).status).toBe('cancelled');
      }
    }

    // Delete: public author or admin; private/personal author only.
    for (const [name, actor, expected] of [
      ['admin', admin, 204],
      ['author', author, 204],
      ['member', member, 403],
      ['outsider', outsider, 404],
      ['anon', anon, 401],
    ] as [string, Actor, number][]) {
      const fresh = await createEvent(author, {
        projectId: project.id,
        title: `${name} delete fixture`,
        startsAt: STARTS,
        endsAt: ENDS,
      });
      expect(
        (await call(actor, `/calendar/events/${fresh.id}`, { method: 'DELETE' })).status,
        `${name} public delete`,
      ).toBe(expected);
    }

    for (const [name, actor, expected] of [
      ['admin', admin, 404],
      ['member', member, 404],
      ['author', author, 204],
    ] as [string, Actor, number][]) {
      const fresh = await createEvent(author, {
        projectId: project.id,
        title: `${name} private delete fixture`,
        visibility: 'private',
        startsAt: STARTS,
        endsAt: ENDS,
      });
      expect(
        (await call(actor, `/calendar/events/${fresh.id}`, { method: 'DELETE' })).status,
        `${name} private delete`,
      ).toBe(expected);
    }

    // Respond: attendees only; readable non-attendees get 403, others 404.
    const respondExpected: Record<string, number> = {
      member: 200,
      admin: 403,
      author: 403,
      outsider: 404,
      anon: 401,
    };
    for (const [name, actor] of [
      ['member', member],
      ['admin', admin],
      ['author', author],
      ['outsider', outsider],
      ['anon', anon],
    ] as [string, Actor][]) {
      expect(
        (
          await call(actor, `/calendar/events/${publicEvent.id}/response`, {
            method: 'PUT',
            body: JSON.stringify({ response: 'accepted' }),
          })
        ).status,
        `${name} respond`,
      ).toBe(respondExpected[name]);
    }
  });
});
