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

type Actor = { id: string; cookie: string };

let run = 0;

async function makeActor(role: 'admin' | 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `perm-doc-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, cookie: `session=${token}` };
}

async function call(actor: Actor, path: string, init: RequestInit = {}) {
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        origin,
        'x-requested-with': 'collab',
        cookie: actor.cookie,
        ...(init.headers ?? {}),
      },
    }),
    bindings as unknown as Env,
    ctx,
  );
}

async function uploadDocument(actor: Actor, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.append('file', new File([new TextEncoder().encode('body')], 'doc.txt'));
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  const response = await app.fetch(
    new Request(`${origin}/api/v1/documents`, {
      method: 'POST',
      body: form,
      headers: { origin, 'x-requested-with': 'collab', cookie: actor.cookie },
    }),
    bindings as unknown as Env,
    ctx,
  );
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; visibility: string; projectId: string | null };
}

async function projectFor(admin: Actor, memberIds: string[]) {
  const response = await call(admin, '/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Doc permissions ${Date.now()}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

describe('document permission matrix', () => {
  it('matches the documented outcomes for rename, move, publish and delete', async () => {
    const admin = await makeActor('admin');
    const author = await makeActor('member');
    const other = await makeActor('member');
    const outsider = await makeActor('member');
    const project = await projectFor(admin, [author.id, other.id]);

    const publicDoc = await uploadDocument(author, { projectId: project.id });
    expect(publicDoc.visibility).toBe('public');

    // Read: project members and admins, never non-members.
    expect((await call(other, `/documents/${publicDoc.id}`)).status).toBe(200);
    expect((await call(admin, `/documents/${publicDoc.id}`)).status).toBe(200);
    expect((await call(outsider, `/documents/${publicDoc.id}`)).status).toBe(404);

    // Rename: uploader or admin only for a public document.
    expect(
      (
        await call(author, `/documents/${publicDoc.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: 'renamed.txt' }),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(other, `/documents/${publicDoc.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: 'nope.txt' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call(admin, `/documents/${publicDoc.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: 'admin-renamed.txt' }),
        })
      ).status,
    ).toBe(200);

    // Publish: author only, and a public document is a no-op.
    expect(
      (await call(other, `/documents/${publicDoc.id}/publish`, { method: 'POST' })).status,
    ).toBe(403);
    expect(
      (await call(admin, `/documents/${publicDoc.id}/publish`, { method: 'POST' })).status,
    ).toBe(403);
    expect(
      (await call(author, `/documents/${publicDoc.id}/publish`, { method: 'POST' })).status,
    ).toBe(200);

    // Delete: uploader or admin; another member is forbidden.
    expect((await call(other, `/documents/${publicDoc.id}`, { method: 'DELETE' })).status).toBe(
      403,
    );
    expect((await call(admin, `/documents/${publicDoc.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );

    // Private project document: only the author can read or publish it.
    const privateDoc = await uploadDocument(author, {
      projectId: project.id,
      visibility: 'private',
    });
    for (const reader of [admin, other, outsider]) {
      expect((await call(reader, `/documents/${privateDoc.id}`)).status).toBe(404);
      expect(
        (await call(reader, `/documents/${privateDoc.id}/publish`, { method: 'POST' })).status,
      ).toBe(404);
      expect((await call(reader, `/documents/${privateDoc.id}`, { method: 'DELETE' })).status).toBe(
        404,
      );
    }
    expect(
      (await call(author, `/documents/${privateDoc.id}/publish`, { method: 'POST' })).status,
    ).toBe(200);
    expect(
      (
        await call(other, `/documents/${privateDoc.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: 'x.txt' }),
        })
      ).status,
    ).toBe(403);

    // Personal document: owner only, admins included.
    const personalDoc = await uploadDocument(author);
    for (const reader of [admin, other, outsider]) {
      expect((await call(reader, `/documents/${personalDoc.id}`)).status).toBe(404);
      expect(
        (await call(reader, `/documents/${personalDoc.id}`, { method: 'DELETE' })).status,
      ).toBe(404);
    }
    expect((await call(author, `/documents/${personalDoc.id}`)).status).toBe(200);
  });
});
