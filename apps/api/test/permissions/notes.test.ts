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
    email: `perm-note-${role}-${Date.now()}-${run}@example.com`,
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

async function createNote(actor: Actor, body: Record<string, unknown>) {
  const response = await call(actor, '/notes', { method: 'POST', body: JSON.stringify(body) });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; version: number };
}

async function createFolder(actor: Actor, body: Record<string, unknown>) {
  const response = await call(actor, '/folders', { method: 'POST', body: JSON.stringify(body) });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

describe('note and folder permission matrix', () => {
  it('matches the documented outcomes for reads, writes, publish and delete', async () => {
    const admin = await makeActor('admin');
    const memberA = await makeActor('member');
    const memberA2 = await makeActor('member');
    const outsider = await makeActor('member');

    const projectResponse = await call(admin, '/projects', {
      method: 'POST',
      body: JSON.stringify({
        name: `Notes permissions ${Date.now()}`,
        memberIds: [memberA.id, memberA2.id],
      }),
    });
    expect(projectResponse.status).toBe(201);
    const project = (await projectResponse.json()) as { id: string };

    const publicNote = await createNote(memberA, {
      projectId: project.id,
      title: 'Public fixture',
    });
    const privateNote = await createNote(memberA, {
      projectId: project.id,
      title: 'Private fixture',
      visibility: 'private',
    });
    const personalNote = await createNote(memberA, { title: 'Personal fixture' });
    const folder = await createFolder(memberA, {
      kind: 'note',
      projectId: project.id,
      name: 'Shared folder',
    });

    const readers: [string, Actor, { public: number; private: number; personal: number }][] = [
      ['admin', admin, { public: 200, private: 404, personal: 404 }],
      ['memberA2', memberA2, { public: 200, private: 404, personal: 404 }],
      ['outsider', outsider, { public: 404, private: 404, personal: 404 }],
      ['anon', anon, { public: 401, private: 401, personal: 401 }],
    ];

    for (const [name, actor, expected] of readers) {
      expect((await call(actor, `/notes/${publicNote.id}`)).status, `${name} public read`).toBe(
        expected.public,
      );
      expect((await call(actor, `/notes/${privateNote.id}`)).status, `${name} private read`).toBe(
        expected.private,
      );
      expect((await call(actor, `/notes/${personalNote.id}`)).status, `${name} personal read`).toBe(
        expected.personal,
      );

      const projectList = await call(actor, `/notes?scope=project&projectId=${project.id}`);
      if (actor.cookie) {
        expect(projectList.status, `${name} project list`).toBe(actor === outsider ? 404 : 200);
        if (projectList.status === 200) {
          const ids = ((await projectList.json()) as { items: { id: string }[] }).items.map(
            (item) => item.id,
          );
          expect(ids).toContain(publicNote.id);
          expect(ids).not.toContain(privateNote.id);
        }
        const personalList = await call(actor, '/notes?scope=personal');
        expect(personalList.status, `${name} personal list`).toBe(200);
        const personalIds = ((await personalList.json()) as { items: { id: string }[] }).items.map(
          (item) => item.id,
        );
        if (actor === memberA) expect(personalIds).toContain(personalNote.id);
        else expect(personalIds).not.toContain(personalNote.id);
      } else {
        expect(projectList.status, `${name} project list`).toBe(401);
      }
    }

    // Public notes: any project member and admins edit; outsiders cannot see them.
    for (const actor of [memberA2, admin]) {
      const target = await createNote(memberA, {
        projectId: project.id,
        title: 'Editable',
      });
      expect(
        (
          await call(actor, `/notes/${target.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ version: 1, title: 'Edited' }),
          })
        ).status,
      ).toBe(200);
    }
    expect(
      (
        await call(outsider, `/notes/${publicNote.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ version: publicNote.version, title: 'Nope' }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(memberA2, `/notes/${privateNote.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ version: privateNote.version, title: 'Nope' }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(admin, `/notes/${privateNote.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ version: privateNote.version, title: 'Nope' }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(memberA2, `/notes/${personalNote.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ version: personalNote.version, title: 'Nope' }),
        })
      ).status,
    ).toBe(404);

    // Publish is author-only.
    expect(
      (await call(memberA2, `/notes/${privateNote.id}/publish`, { method: 'POST' })).status,
    ).toBe(404);
    expect(
      (await call(memberA, `/notes/${privateNote.id}/publish`, { method: 'POST' })).status,
    ).toBe(200);

    // Delete: author on private/personal; author or admin on public.
    const publicByAuthor = await createNote(memberA, {
      projectId: project.id,
      title: 'Author delete',
    });
    expect((await call(memberA, `/notes/${publicByAuthor.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );

    const publicByAdmin = await createNote(memberA, {
      projectId: project.id,
      title: 'Admin delete',
    });
    expect((await call(admin, `/notes/${publicByAdmin.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );

    const publicByPeer = await createNote(memberA, {
      projectId: project.id,
      title: 'Peer delete',
    });
    expect((await call(memberA2, `/notes/${publicByPeer.id}`, { method: 'DELETE' })).status).toBe(
      403,
    );
    expect((await call(outsider, `/notes/${publicByPeer.id}`, { method: 'DELETE' })).status).toBe(
      404,
    );
    expect((await call(anon, `/notes/${publicByPeer.id}`, { method: 'DELETE' })).status).toBe(401);

    const privateByAdmin = await createNote(memberA, {
      projectId: project.id,
      title: 'Private guard',
      visibility: 'private',
    });
    expect((await call(admin, `/notes/${privateByAdmin.id}`, { method: 'DELETE' })).status).toBe(
      404,
    );
    expect((await call(memberA, `/notes/${privateByAdmin.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );

    const personalByAdmin = await createNote(memberA, { title: 'Personal guard' });
    expect((await call(admin, `/notes/${personalByAdmin.id}`, { method: 'DELETE' })).status).toBe(
      404,
    );
    expect((await call(memberA, `/notes/${personalByAdmin.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );

    // Folders: read/create for project access, rename for any member, delete for creator/admin.
    const folderAll: [string, Actor, number][] = [
      ['admin', admin, 200],
      ['memberA', memberA, 200],
      ['memberA2', memberA2, 200],
      ['outsider', outsider, 404],
      ['anon', anon, 401],
    ];
    for (const [name, actor, expected] of folderAll) {
      expect(
        (await call(actor, `/folders?kind=note&projectId=${project.id}`)).status,
        `${name} folder list`,
      ).toBe(expected);
    }

    const folderCreate: [string, Actor, number][] = [
      ['admin', admin, 201],
      ['memberA', memberA, 201],
      ['outsider', outsider, 404],
      ['anon', anon, 401],
    ];
    for (const [name, actor, expected] of folderCreate) {
      const response = await call(actor, '/folders', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'note',
          projectId: project.id,
          name: `Create ${name} ${Date.now()}`,
        }),
      });
      expect(response.status, `${name} folder create`).toBe(expected);
    }

    for (const actor of [memberA2, admin]) {
      const target = await createFolder(memberA, {
        kind: 'note',
        projectId: project.id,
        name: `Rename ${actor.id} ${Date.now()}`,
      });
      expect(
        (
          await call(actor, `/folders/${target.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ name: `Renamed ${Date.now()}` }),
          })
        ).status,
      ).toBe(200);
    }

    const deleters: [string, Actor, number][] = [
      ['creator', memberA, 204],
      ['peer', memberA2, 403],
      ['admin', admin, 204],
      ['outsider', outsider, 404],
    ];
    for (const [name, actor, expected] of deleters) {
      const target = await createFolder(memberA, {
        kind: 'note',
        projectId: project.id,
        name: `Delete ${name} ${Date.now()}`,
      });
      expect(
        (await call(actor, `/folders/${target.id}`, { method: 'DELETE' })).status,
        `${name} folder delete`,
      ).toBe(expected);
    }

    // Personal folders are owner-only; anyone can create their own.
    const personalFolder = await createFolder(memberA, { kind: 'note', name: 'Owner only' });
    expect((await call(memberA, '/folders?kind=note')).status).toBe(200);
    const ownFolders = (await (await call(memberA, '/folders?kind=note')).json()) as {
      id: string;
    }[];
    expect(ownFolders.map((entry) => entry.id)).toContain(personalFolder.id);

    const peerFolders = (await (await call(memberA2, '/folders?kind=note')).json()) as {
      id: string;
    }[];
    expect(peerFolders.map((entry) => entry.id)).not.toContain(personalFolder.id);
    expect(
      (
        await call(memberA2, `/folders/${personalFolder.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: 'Stolen' }),
        })
      ).status,
    ).toBe(404);
    expect(
      (await call(memberA2, `/folders/${personalFolder.id}`, { method: 'DELETE' })).status,
    ).toBe(404);
    expect((await call(anon, `/folders/${personalFolder.id}`, { method: 'DELETE' })).status).toBe(
      401,
    );

    // Folders carry no visibility; private notes inside stay author-only.
    const privateInFolder = await createNote(memberA, {
      projectId: project.id,
      folderId: folder.id,
      title: 'Private in shared folder',
      visibility: 'private',
    });
    expect((await call(memberA2, `/notes/${privateInFolder.id}`)).status).toBe(404);
    expect((await call(admin, `/notes/${privateInFolder.id}`)).status).toBe(404);
  });
});
