import { env } from 'cloudflare:test';
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import { activityEvents, notes, projects } from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const db = createDb((env as unknown as Env).DB);
const origin = 'http://localhost:8787';
const bindings = {
  ...env,
  Q_EVENTS: {
    sendBatch: async () => {},
  },
};
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

let run = 0;

async function actor(role: 'admin' | 'member' = 'member') {
  run += 1;
  const user = await makeUser(db, {
    email: `note-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { user, cookie: `session=${token}` };
}

async function call(path: string, init: RequestInit & { cookie: string }) {
  const { cookie, ...rest } = init;
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      ...rest,
      headers: {
        'content-type': 'application/json',
        origin,
        cookie,
        'x-requested-with': 'collab',
        ...(rest.headers ?? {}),
      },
    }),
    bindings as unknown as Env,
    ctx,
  );
}

async function projectFor(admin: { cookie: string }, memberIds: string[] = []) {
  const response = await call('/projects', {
    method: 'POST',
    cookie: admin.cookie,
    body: JSON.stringify({ name: `Notes ${Date.now()} ${Math.random()}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

type Folder = {
  id: string;
  kind: string;
  projectId: string | null;
  parentId: string | null;
  name: string;
};
type Note = {
  id: string;
  projectId: string | null;
  folderId: string | null;
  visibility: string;
  title: string;
  bodyMd: string;
  createdBy: string;
  lastEditedBy: string;
  version: number;
};

async function createFolder(cookie: string, body: Record<string, unknown>): Promise<Folder> {
  const response = await call('/folders', { method: 'POST', cookie, body: JSON.stringify(body) });
  expect(response.status).toBe(201);
  return (await response.json()) as Folder;
}

async function createNote(cookie: string, body: Record<string, unknown>): Promise<Note> {
  const response = await call('/notes', { method: 'POST', cookie, body: JSON.stringify(body) });
  expect(response.status).toBe(201);
  return (await response.json()) as Note;
}

async function listNotes(cookie: string, query: string) {
  return (await call(`/notes?${query}`, { cookie })) as Response;
}

async function noteUpdateActivityCount(noteId: string, actorId: string) {
  const rows = await db
    .select()
    .from(activityEvents)
    .where(
      and(
        eq(activityEvents.type, 'note.updated'),
        eq(activityEvents.entityId, noteId),
        eq(activityEvents.actorId, actorId),
      ),
    );
  return rows;
}

describe('notes API', () => {
  beforeAll(() => {
    // Activity inserts are emitted into D1; the stub queue only needs sendBatch.
  });

  it('keeps private and personal notes invisible to everyone else, including FTS', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const other = await actor();
    const project = await projectFor(admin, [author.user.id, other.user.id]);

    const personal = await createNote(author.cookie, {
      title: 'Personal secret',
      bodyMd: 'my diary',
    });
    expect(personal.projectId).toBeNull();
    expect(personal.visibility).toBe('private');

    const privateNote = await createNote(author.cookie, {
      projectId: project.id,
      title: 'Private plan',
      bodyMd: 'zzzprivate',
      visibility: 'private',
    });

    const readers = [admin, other];
    for (const reader of readers) {
      expect((await call(`/notes/${personal.id}`, { cookie: reader.cookie })).status).toBe(404);
      expect((await call(`/notes/${privateNote.id}`, { cookie: reader.cookie })).status).toBe(404);

      const personalList = (await (await listNotes(reader.cookie, 'scope=personal')).json()) as {
        items: { id: string }[];
      };
      expect(personalList.items.map((item) => item.id)).not.toContain(personal.id);

      const projectList = (await (
        await listNotes(reader.cookie, `scope=project&projectId=${project.id}`)
      ).json()) as { items: { id: string }[] };
      expect(projectList.items.map((item) => item.id)).not.toContain(privateNote.id);

      const search = (await (
        await listNotes(reader.cookie, `scope=project&projectId=${project.id}&q=zzzprivate`)
      ).json()) as { items: unknown[] };
      expect(search.items).toHaveLength(0);
    }

    const ownSearch = (await (
      await listNotes(author.cookie, `scope=project&projectId=${project.id}&q=zzzprivate`)
    ).json()) as { items: { id: string }[] };
    expect(ownSearch.items.map((item) => item.id)).toContain(privateNote.id);
  });

  it('lists metadata only, sorted by updated_at desc, and normalizes bodies', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const project = await projectFor(admin, [author.user.id]);

    const first = await createNote(author.cookie, {
      projectId: project.id,
      title: 'First',
      bodyMd: 'line1\r\nline2\rline3',
    });
    expect(first.bodyMd).toBe('line1\nline2\nline3');

    const second = await createNote(author.cookie, {
      projectId: project.id,
      title: 'Second',
      bodyMd: 'body',
    });
    // Deterministic ordering: make the first note strictly older.
    await db
      .update(notes)
      .set({ updatedAt: Date.now() - 1000 })
      .where(eq(notes.id, first.id));

    const list = (await (
      await listNotes(author.cookie, `scope=project&projectId=${project.id}`)
    ).json()) as { items: Record<string, unknown>[] };
    expect(list.items.map((item) => item.id)).toEqual([second.id, first.id]);
    for (const item of list.items) {
      expect(item).not.toHaveProperty('bodyMd');
    }

    const nul = await call('/notes', {
      method: 'POST',
      cookie: author.cookie,
      body: JSON.stringify({ projectId: project.id, title: 'Nul', bodyMd: 'a\u0000b' }),
    });
    expect(nul.status).toBe(422);
    expect(((await nul.json()) as { error: { code: string } }).error.code).toBe(
      'validation_failed',
    );

    const oversized = await call('/notes', {
      method: 'POST',
      cookie: author.cookie,
      body: JSON.stringify({
        projectId: project.id,
        title: 'Big',
        bodyMd: 'a'.repeat(500 * 1024 + 1),
      }),
    });
    expect(oversized.status).toBe(413);
  });

  it('returns the current copy on a concurrent update', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const project = await projectFor(admin, [author.user.id]);
    const note = await createNote(author.cookie, {
      projectId: project.id,
      title: 'Concurrent',
      bodyMd: 'base',
    });

    const first = await call(`/notes/${note.id}`, {
      method: 'PATCH',
      cookie: author.cookie,
      body: JSON.stringify({ version: 1, bodyMd: 'first write' }),
    });
    expect(first.status).toBe(200);

    const second = await call(`/notes/${note.id}`, {
      method: 'PATCH',
      cookie: author.cookie,
      body: JSON.stringify({ version: 1, bodyMd: 'stale write' }),
    });
    expect(second.status).toBe(409);
    const conflict = (await second.json()) as {
      error: { code: string; details: { note: Note } };
    };
    expect(conflict.error.code).toBe('version_conflict');
    expect(conflict.error.details.note.version).toBe(2);
    expect(conflict.error.details.note.bodyMd).toBe('first write');
  });

  it('validates folder references, moves notes and publishes author-only', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const other = await actor();
    const project = await projectFor(admin, [author.user.id, other.user.id]);
    const noteFolder = await createFolder(author.cookie, {
      kind: 'note',
      projectId: project.id,
      name: 'Notes',
    });
    const documentFolder = await createFolder(author.cookie, {
      kind: 'document',
      projectId: project.id,
      name: 'Files',
    });
    const personalFolder = await createFolder(author.cookie, { kind: 'note', name: 'Mine' });

    const wrongKind = await call('/notes', {
      method: 'POST',
      cookie: author.cookie,
      body: JSON.stringify({
        projectId: project.id,
        folderId: documentFolder.id,
        title: 'Wrong folder',
      }),
    });
    expect(wrongKind.status).toBe(422);

    const crossScope = await call('/notes', {
      method: 'POST',
      cookie: author.cookie,
      body: JSON.stringify({ projectId: project.id, folderId: personalFolder.id, title: 'Cross' }),
    });
    expect(crossScope.status).toBe(422);

    const hiddenFolder = await call('/notes', {
      method: 'POST',
      cookie: other.cookie,
      body: JSON.stringify({ folderId: personalFolder.id, title: 'Not mine' }),
    });
    expect(hiddenFolder.status).toBe(404);

    const note = await createNote(author.cookie, {
      projectId: project.id,
      title: 'Movable',
      visibility: 'private',
    });
    const moved = await call(`/notes/${note.id}`, {
      method: 'PATCH',
      cookie: author.cookie,
      body: JSON.stringify({ version: 1, folderId: noteFolder.id }),
    });
    expect(moved.status).toBe(200);
    const movedNote = (await moved.json()) as Note;
    expect(movedNote.folderId).toBe(noteFolder.id);
    expect(movedNote.projectId).toBe(project.id);
    expect(movedNote.visibility).toBe('private');

    // Private notes stay invisible, so a non-author publish attempt is 404.
    expect(
      (
        await call(`/notes/${note.id}/publish`, {
          method: 'POST',
          cookie: other.cookie,
        })
      ).status,
    ).toBe(404);
    const published = await call(`/notes/${note.id}/publish`, {
      method: 'POST',
      cookie: author.cookie,
    });
    expect(published.status).toBe(200);
    expect(((await published.json()) as Note).visibility).toBe('public');
    expect((await call(`/notes/${note.id}`, { cookie: other.cookie })).status).toBe(200);

    const personal = await createNote(author.cookie, { title: 'Cannot publish' });
    expect(
      (
        await call(`/notes/${personal.id}/publish`, {
          method: 'POST',
          cookie: author.cookie,
        })
      ).status,
    ).toBe(422);

    // Public notes are editable by any project member; last_edited_by follows.
    const edited = await call(`/notes/${note.id}`, {
      method: 'PATCH',
      cookie: other.cookie,
      body: JSON.stringify({ version: movedNote.version + 1, title: 'Edited by other' }),
    });
    expect(edited.status).toBe(200);
    expect(((await edited.json()) as Note).lastEditedBy).toBe(other.user.id);
  });

  it('enforces every folder rule', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const peer = await actor();
    const outsider = await actor();
    const project = await projectFor(admin, [member.user.id, peer.user.id]);

    const root = await createFolder(member.cookie, {
      kind: 'note',
      projectId: project.id,
      name: 'Root',
    });
    const child = await createFolder(peer.cookie, {
      kind: 'note',
      projectId: project.id,
      parentId: root.id,
      name: 'Child',
    });

    const duplicate = await call('/folders', {
      method: 'POST',
      cookie: peer.cookie,
      body: JSON.stringify({ kind: 'note', projectId: project.id, name: 'root' }),
    });
    expect(duplicate.status).toBe(409);
    expect(((await duplicate.json()) as { error: { code: string } }).error.code).toBe('name_taken');

    const wrongKindParent = await call('/folders', {
      method: 'POST',
      cookie: member.cookie,
      body: JSON.stringify({
        kind: 'document',
        projectId: project.id,
        parentId: root.id,
        name: 'Doc child',
      }),
    });
    expect(wrongKindParent.status).toBe(422);

    const list = (await (
      await call(`/folders?kind=note&projectId=${project.id}`, { cookie: peer.cookie })
    ).json()) as Folder[];
    expect(list.map((folder) => folder.id)).toEqual(expect.arrayContaining([root.id, child.id]));

    const cycle = await call(`/folders/${root.id}`, {
      method: 'PATCH',
      cookie: member.cookie,
      body: JSON.stringify({ parentId: child.id }),
    });
    expect(cycle.status).toBe(422);
    const self = await call(`/folders/${root.id}`, {
      method: 'PATCH',
      cookie: member.cookie,
      body: JSON.stringify({ parentId: root.id }),
    });
    expect(self.status).toBe(422);

    const sibling = await createFolder(peer.cookie, {
      kind: 'note',
      projectId: project.id,
      parentId: root.id,
      name: 'Sibling',
    });
    const renamed = await call(`/folders/${child.id}`, {
      method: 'PATCH',
      cookie: peer.cookie,
      body: JSON.stringify({ name: 'Renamed' }),
    });
    expect(renamed.status).toBe(200);
    const duplicateRename = await call(`/folders/${sibling.id}`, {
      method: 'PATCH',
      cookie: peer.cookie,
      body: JSON.stringify({ name: 'renamed' }),
    });
    expect(duplicateRename.status).toBe(409);

    await createNote(member.cookie, {
      projectId: project.id,
      folderId: root.id,
      title: 'Blocks delete',
    });
    const notEmpty = await call(`/folders/${root.id}`, {
      method: 'DELETE',
      cookie: member.cookie,
    });
    expect(notEmpty.status).toBe(409);
    expect(((await notEmpty.json()) as { error: { code: string } }).error.code).toBe(
      'folder_not_empty',
    );

    // Peer cannot delete the creator's folder; admins can.
    const deletable = await createFolder(member.cookie, {
      kind: 'note',
      projectId: project.id,
      name: 'Deletable',
    });
    const peerDelete = await call(`/folders/${deletable.id}`, {
      method: 'DELETE',
      cookie: peer.cookie,
    });
    expect(peerDelete.status).toBe(403);
    const adminDelete = await call(`/folders/${deletable.id}`, {
      method: 'DELETE',
      cookie: admin.cookie,
    });
    expect(adminDelete.status).toBe(204);

    const personal = await createFolder(member.cookie, { kind: 'note', name: 'Personal' });
    const outsiderList = (await (
      await call('/folders?kind=note', { cookie: outsider.cookie })
    ).json()) as Folder[];
    expect(outsiderList.map((folder) => folder.id)).not.toContain(personal.id);
    expect(
      (
        await call(`/folders/${personal.id}`, {
          method: 'PATCH',
          cookie: outsider.cookie,
          body: JSON.stringify({ name: 'Stolen' }),
        })
      ).status,
    ).toBe(404);

    // Project folders are visible for project access only.
    expect(
      (await call(`/folders?kind=note&projectId=${project.id}`, { cookie: outsider.cookie }))
        .status,
    ).toBe(404);
  });

  it('throttles note.updated activity per author and note', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const project = await projectFor(admin, [author.user.id]);
    const note = await createNote(author.cookie, {
      projectId: project.id,
      title: 'Activity',
      bodyMd: 'one',
    });

    const created = await db
      .select()
      .from(activityEvents)
      .where(and(eq(activityEvents.type, 'note.created'), eq(activityEvents.entityId, note.id)));
    expect(created).toHaveLength(1);

    const firstUpdate = await call(`/notes/${note.id}`, {
      method: 'PATCH',
      cookie: author.cookie,
      body: JSON.stringify({ version: 1, bodyMd: 'two' }),
    });
    expect(firstUpdate.status).toBe(200);
    const secondUpdate = await call(`/notes/${note.id}`, {
      method: 'PATCH',
      cookie: author.cookie,
      body: JSON.stringify({ version: 2, bodyMd: 'three' }),
    });
    expect(secondUpdate.status).toBe(200);

    let updates = await noteUpdateActivityCount(note.id, author.user.id);
    expect(updates).toHaveLength(1);

    // Age the event outside the 10-minute window; the next edit emits again.
    await db
      .update(activityEvents)
      .set({ createdAt: Date.now() - 11 * 60 * 1000 })
      .where(eq(activityEvents.id, updates[0]!.id));
    const thirdUpdate = await call(`/notes/${note.id}`, {
      method: 'PATCH',
      cookie: author.cookie,
      body: JSON.stringify({ version: 3, bodyMd: 'four' }),
    });
    expect(thirdUpdate.status).toBe(200);
    updates = await noteUpdateActivityCount(note.id, author.user.id);
    expect(updates).toHaveLength(2);

    // Private notes never emit project activity.
    const privateNote = await createNote(author.cookie, {
      projectId: project.id,
      title: 'Quiet',
      visibility: 'private',
    });
    await call(`/notes/${privateNote.id}`, {
      method: 'PATCH',
      cookie: author.cookie,
      body: JSON.stringify({ version: 1, bodyMd: 'silent' }),
    });
    expect(await noteUpdateActivityCount(privateNote.id, author.user.id)).toHaveLength(0);
  });

  it('rejects writes in archived projects but keeps reads working', async () => {
    const admin = await actor('admin');
    const member = await actor();
    const project = await projectFor(admin, [member.user.id]);
    const folder = await createFolder(member.cookie, {
      kind: 'note',
      projectId: project.id,
      name: 'Before archive',
    });
    const note = await createNote(member.cookie, {
      projectId: project.id,
      folderId: folder.id,
      title: 'Readable',
      bodyMd: 'still here',
    });

    const archived = await call(`/projects/${project.id}/archive`, {
      method: 'POST',
      cookie: admin.cookie,
    });
    expect(archived.status).toBe(204);
    const projectRow = await db.select().from(projects).where(eq(projects.id, project.id)).get();
    expect(projectRow?.status).toBe('archived');

    const writes: Response[] = [
      await call('/notes', {
        method: 'POST',
        cookie: member.cookie,
        body: JSON.stringify({ projectId: project.id, title: 'Blocked' }),
      }),
      await call(`/notes/${note.id}`, {
        method: 'PATCH',
        cookie: member.cookie,
        body: JSON.stringify({ version: 1, title: 'Blocked' }),
      }),
      await call(`/notes/${note.id}`, { method: 'DELETE', cookie: member.cookie }),
      await call('/folders', {
        method: 'POST',
        cookie: member.cookie,
        body: JSON.stringify({ kind: 'note', projectId: project.id, name: 'Blocked' }),
      }),
      await call(`/folders/${folder.id}`, {
        method: 'PATCH',
        cookie: member.cookie,
        body: JSON.stringify({ name: 'Blocked' }),
      }),
    ];
    for (const response of writes) {
      expect(response.status).toBe(409);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
        'project_archived',
      );
    }

    expect((await call(`/notes/${note.id}`, { cookie: member.cookie })).status).toBe(200);
    expect(
      (await call(`/notes?scope=project&projectId=${project.id}`, { cookie: member.cookie }))
        .status,
    ).toBe(200);
  });

  it('drops deleted notes from FTS and lists', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const project = await projectFor(admin, [author.user.id]);
    const note = await createNote(author.cookie, {
      projectId: project.id,
      title: 'Ephemeral',
      bodyMd: 'unique-token-delete',
    });

    const before = (await (
      await listNotes(author.cookie, `scope=project&projectId=${project.id}&q=unique-token-delete`)
    ).json()) as { items: { id: string }[] };
    expect(before.items.map((item) => item.id)).toContain(note.id);

    expect(
      (await call(`/notes/${note.id}`, { method: 'DELETE', cookie: author.cookie })).status,
    ).toBe(204);
    expect((await call(`/notes/${note.id}`, { cookie: author.cookie })).status).toBe(404);
    const after = (await (
      await listNotes(author.cookie, `scope=project&projectId=${project.id}&q=unique-token-delete`)
    ).json()) as { items: unknown[] };
    expect(after.items).toHaveLength(0);
  });
});
