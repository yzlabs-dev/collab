import { MAX_UPLOAD_BYTES, createIdGenerator } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { deleteOrphanFiles } from '../src/cron/orphan-files';
import { createDb } from '../src/db/client';
import { activityEvents, documents, files } from '../src/db/schema';
import type { Env } from '../src/env';
import { canReadFile } from '../src/services/files';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

const db = createDb((env as unknown as Env).DB);
const ids = createIdGenerator();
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
    email: `doc-${role}-${Date.now()}-${run}@example.com`,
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

async function upload(
  path: '/documents' | '/files',
  cookie: string,
  filename: string,
  bytes: Uint8Array | string,
  fields: Record<string, string> = {},
) {
  const form = new FormData();
  const body = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  form.append('file', new File([body], filename));
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      method: 'POST',
      body: form,
      headers: { origin, cookie, 'x-requested-with': 'collab' },
    }),
    bindings as unknown as Env,
    ctx,
  );
}

async function uploadDocument(
  cookie: string,
  filename: string,
  bytes: Uint8Array | string,
  fields: Record<string, string> = {},
) {
  return upload('/documents', cookie, filename, bytes, fields);
}

async function createDocumentOrThrow(
  cookie: string,
  filename: string,
  bytes: Uint8Array | string,
  fields: Record<string, string> = {},
) {
  const response = await uploadDocument(cookie, filename, bytes, fields);
  expect(response.status).toBe(201);
  return (await response.json()) as Document;
}

type Document = {
  id: string;
  fileId: string;
  projectId: string | null;
  folderId: string | null;
  visibility: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdBy: string;
};

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

async function projectFor(cookie: string, memberIds: string[] = []) {
  const response = await call('/projects', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ name: `Docs ${Date.now()} ${Math.random()}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string };
}

async function folderFor(cookie: string, kind: 'note' | 'document', projectId?: string) {
  const response = await call('/folders', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ kind, projectId, name: `Folder ${Math.random()}` }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { id: string; kind: string; projectId: string | null };
}

async function r2Keys(): Promise<string[]> {
  const listed = await (env as unknown as Env).FILES.list();
  return listed.objects.map((object) => object.key);
}

describe('files and documents API', () => {
  it('rejects a 25 MB + 1 byte upload with 413 and leaves no R2 object', async () => {
    const user = await actor();
    const before = await r2Keys();
    const response = await uploadDocument(
      user.cookie,
      'huge.bin',
      new Uint8Array(MAX_UPLOAD_BYTES + 1),
    );
    expect(response.status).toBe(413);
    const after = await r2Keys();
    expect(after.sort()).toEqual(before.sort());
  }, 60_000);

  it('rejects html, svg and a renamed executable, but accepts a real image', async () => {
    const user = await actor();

    const html = await uploadDocument(user.cookie, 'page.html', '<html><body>x</body></html>');
    expect(html.status).toBe(415);

    const svg = await uploadDocument(
      user.cookie,
      'logo.svg',
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    );
    expect(svg.status).toBe(415);

    const disguisedHtml = await uploadDocument(
      user.cookie,
      'innocent.txt',
      '<!doctype html><html></html>',
    );
    expect(disguisedHtml.status).toBe(415);

    const disguisedSvg = await uploadDocument(
      user.cookie,
      'innocent.png',
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    );
    expect(disguisedSvg.status).toBe(415);

    // MZ header: a Windows executable renamed to .png must be sniffed out.
    const exe = await uploadDocument(
      user.cookie,
      'photo.png',
      new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]),
    );
    expect(exe.status).toBe(415);

    const image = await createDocumentOrThrow(user.cookie, 'photo.png', PNG);
    expect(image.mimeType).toBe('image/png');
  });

  it('serves downloads and previews with the exact spec headers', async () => {
    const user = await actor();
    const document = await createDocumentOrThrow(user.cookie, 'photo.png', PNG);

    const download = await call(`/documents/${document.id}/download`, { cookie: user.cookie });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('image/png');
    expect(download.headers.get('content-length')).toBe(String(PNG.length));
    expect(download.headers.get('x-content-type-options')).toBe('nosniff');
    expect(download.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
    expect(download.headers.get('cache-control')).toBe('private, no-store');
    expect(download.headers.get('content-disposition')).toBe('attachment');
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(PNG);

    const preview = await call(`/documents/${document.id}/preview`, { cookie: user.cookie });
    expect(preview.status).toBe(200);
    expect(preview.headers.get('content-disposition')).toBe('inline');
    await preview.arrayBuffer();

    const text = await createDocumentOrThrow(user.cookie, 'notes.txt', 'hello');
    const unsupported = await call(`/documents/${text.id}/preview`, { cookie: user.cookie });
    expect(unsupported.status).toBe(415);
  });

  it('returns 404 for a private document to other users and admins', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const other = await actor();
    const personal = await createDocumentOrThrow(author.cookie, 'secret.txt', 'secret');

    for (const reader of [admin, other]) {
      expect((await call(`/documents/${personal.id}`, { cookie: reader.cookie })).status).toBe(404);
      expect(
        (await call(`/documents/${personal.id}/download`, { cookie: reader.cookie })).status,
      ).toBe(404);
      expect(
        (await call(`/documents/${personal.id}/preview`, { cookie: reader.cookie })).status,
      ).toBe(404);
    }
    expect(
      (await call(`/documents/${personal.id}/download`, { cookie: author.cookie })).status,
    ).toBe(200);
  });

  it('keeps unattached files uploader-only and exposes canReadFile', async () => {
    const owner = await actor();
    const other = await actor();
    const response = await upload('/files', owner.cookie, 'note.txt', 'hello');
    expect(response.status).toBe(201);
    const file = (await response.json()) as { id: string; mimeType: string; sizeBytes: number };
    expect(file.mimeType).toBe('text/plain');
    expect(file.sizeBytes).toBe(5);

    expect(await canReadFile(bindings as unknown as Env, owner.user, file.id)).toBe(true);
    expect(await canReadFile(bindings as unknown as Env, other.user, file.id)).toBe(false);
    expect((await call(`/files/${file.id}/download`, { cookie: owner.cookie })).status).toBe(200);
    expect((await call(`/files/${file.id}/download`, { cookie: other.cookie })).status).toBe(404);
  });

  it('validates document folders by kind, scope and deletion', async () => {
    const admin = await actor('admin');
    const user = await actor();
    const projectA = await projectFor(admin.cookie, [user.user.id]);
    const projectB = await projectFor(admin.cookie, [user.user.id]);

    const noteFolder = await folderFor(user.cookie, 'note');
    const docFolderA = await folderFor(user.cookie, 'document', projectA.id);
    const docFolderB = await folderFor(user.cookie, 'document', projectB.id);

    const wrongKind = await uploadDocument(user.cookie, 'a.txt', 'a', {
      projectId: projectA.id,
      folderId: noteFolder.id,
    });
    expect(wrongKind.status).toBe(404);

    const wrongScope = await uploadDocument(user.cookie, 'a.txt', 'a', {
      projectId: projectA.id,
      folderId: docFolderB.id,
    });
    expect(wrongScope.status).toBe(404);

    const personalWithProjectFolder = await uploadDocument(user.cookie, 'a.txt', 'a', {
      folderId: docFolderA.id,
    });
    expect(personalWithProjectFolder.status).toBe(404);

    const doomed = await folderFor(user.cookie, 'document');
    expect(
      (await call(`/folders/${doomed.id}`, { method: 'DELETE', cookie: user.cookie })).status,
    ).toBe(204);
    const deletedFolder = await uploadDocument(user.cookie, 'a.txt', 'a', {
      folderId: doomed.id,
    });
    expect(deletedFolder.status).toBe(404);

    const document = await createDocumentOrThrow(user.cookie, 'a.txt', 'a', {
      projectId: projectA.id,
      folderId: docFolderA.id,
      visibility: 'private',
    });
    const moved = await call(`/documents/${document.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      body: JSON.stringify({ folderId: docFolderB.id }),
    });
    expect(moved.status).toBe(404);

    const movedInScope = await call(`/documents/${document.id}`, {
      method: 'PATCH',
      cookie: user.cookie,
      body: JSON.stringify({ folderId: null, name: 'renamed.txt' }),
    });
    expect(movedInScope.status).toBe(200);
    const body = (await movedInScope.json()) as Document;
    expect(body.folderId).toBeNull();
    expect(body.projectId).toBe(projectA.id);
    expect(body.visibility).toBe('private');
  });

  it('lists scoped document metadata by folder, root and name query', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const other = await actor();
    const project = await projectFor(admin.cookie, [author.user.id, other.user.id]);
    const folder = await folderFor(author.cookie, 'document', project.id);

    const inFolder = await createDocumentOrThrow(author.cookie, 'roadmap.txt', 'x', {
      projectId: project.id,
      folderId: folder.id,
      visibility: 'public',
    });
    const atRoot = await createDocumentOrThrow(author.cookie, 'budget.csv', 'x', {
      projectId: project.id,
      visibility: 'public',
    });
    const privateDoc = await createDocumentOrThrow(author.cookie, 'secret-plan.txt', 'x', {
      projectId: project.id,
      visibility: 'private',
    });

    const folderList = (await (
      await call(`/documents?scope=project&projectId=${project.id}&folderId=${folder.id}`, {
        cookie: other.cookie,
      })
    ).json()) as { items: Document[] };
    expect(folderList.items.map((item) => item.id)).toEqual([inFolder.id]);

    const rootList = (await (
      await call(`/documents?scope=project&projectId=${project.id}&root=true`, {
        cookie: other.cookie,
      })
    ).json()) as { items: Document[] };
    expect(rootList.items.map((item) => item.id).sort()).toEqual([atRoot.id].sort());

    const search = (await (
      await call(`/documents?scope=project&projectId=${project.id}&q=roadmap`, {
        cookie: other.cookie,
      })
    ).json()) as { items: Document[] };
    expect(search.items.map((item) => item.id)).toEqual([inFolder.id]);

    const allForOther = (await (
      await call(`/documents?scope=project&projectId=${project.id}`, { cookie: other.cookie })
    ).json()) as { items: Document[] };
    expect(allForOther.items.map((item) => item.id)).not.toContain(privateDoc.id);

    const personal = (await (
      await call('/documents?scope=personal', { cookie: author.cookie })
    ).json()) as { items: Document[] };
    expect(personal.items).toEqual([]);
  });

  it('emits document.uploaded only for public project documents', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const project = await projectFor(admin.cookie, [author.user.id]);

    const publicDoc = await createDocumentOrThrow(author.cookie, 'public.txt', 'x', {
      projectId: project.id,
    });
    const privateDoc = await createDocumentOrThrow(author.cookie, 'private.txt', 'x', {
      projectId: project.id,
      visibility: 'private',
    });
    expect(privateDoc.visibility).toBe('private');

    const events = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.entityId, publicDoc.id));
    expect(events.map((event) => event.type)).toEqual(['document.uploaded']);

    const privateEvents = await db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.entityId, privateDoc.id));
    expect(privateEvents).toEqual([]);
  });

  it('deletes only old unreferenced files in the orphan sweep', async () => {
    const user = await actor();
    const old = Date.now() - 25 * 60 * 60 * 1000;
    const recent = Date.now() - 60 * 60 * 1000;

    async function storedFile(createdAt: number, key: string) {
      const id = ids.ulid();
      const r2Key = `files/2026/01/${key}`;
      await (env as unknown as Env).FILES.put(r2Key, new Uint8Array([1, 2, 3]));
      await db
        .insert(files)
        .values({
          id,
          r2Key,
          name: `${key}.bin`,
          mimeType: 'application/octet-stream',
          sizeBytes: 3,
          uploadedBy: user.user.id,
          createdAt,
          deletedAt: null,
        })
        .run();
      return { id, r2Key };
    }

    const oldOrphan = await storedFile(old, 'old-orphan');
    const oldReferenced = await storedFile(old, 'old-referenced');
    const recentOrphan = await storedFile(recent, 'recent-orphan');

    await db
      .insert(documents)
      .values({
        id: ids.ulid(),
        fileId: oldReferenced.id,
        projectId: null,
        folderId: null,
        visibility: 'private',
        name: 'kept',
        createdBy: user.user.id,
        createdAt: old,
        updatedAt: old,
        deletedAt: null,
      })
      .run();

    const deleted = await deleteOrphanFiles(bindings as unknown as Env);
    expect(deleted).toBeGreaterThanOrEqual(1);

    expect(await (env as unknown as Env).FILES.head(oldOrphan.r2Key)).toBeNull();
    expect(await (env as unknown as Env).FILES.head(oldReferenced.r2Key)).not.toBeNull();
    expect(await (env as unknown as Env).FILES.head(recentOrphan.r2Key)).not.toBeNull();

    const oldRow = await db.select().from(files).where(eq(files.id, oldOrphan.id)).get();
    expect(oldRow?.deletedAt).not.toBeNull();
    const referencedRow = await db.select().from(files).where(eq(files.id, oldReferenced.id)).get();
    expect(referencedRow?.deletedAt).toBeNull();
    const recentRow = await db.select().from(files).where(eq(files.id, recentOrphan.id)).get();
    expect(recentRow?.deletedAt).toBeNull();
  });
});
