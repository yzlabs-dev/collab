import { DocumentDto, FileDto, MAX_UPLOAD_BYTES, MessageDto, MessagePage } from '@collab/shared';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { app } from '../src/app';
import { deleteOrphanFiles } from '../src/cron/orphan-files';
import { createDb } from '../src/db/client';
import { documents, files, messageAttachments } from '../src/db/schema';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';
import { connectWebSocket, type TestWebSocketClient, WS_TEST_ORIGIN } from './helpers/ws';

const db = createDb((env as unknown as Env).DB);
const bindings = {
  ...(env as unknown as Env),
  Q_EVENTS: { sendBatch: async () => {} },
} as unknown as Env;
const ctx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

const CSRF = { origin: WS_TEST_ORIGIN, 'x-requested-with': 'collab' };
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

interface TestActor {
  id: string;
  role: 'admin' | 'member';
  cookie: string;
}

const IdResponse = z.object({ id: z.string() });

let run = 0;
const clients: TestWebSocketClient[] = [];

afterEach(() => {
  for (const client of clients.splice(0)) {
    try {
      client.close();
    } catch {
      // Already closed by the server.
    }
  }
});

async function actor(role: 'admin' | 'member' = 'member'): Promise<TestActor> {
  run += 1;
  const user = await makeUser(db, {
    email: `attach-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(WS_TEST_ORIGIN));
  return { id: user.id, role, cookie: `session=${token}` };
}

async function call(member: TestActor, path: string, init: RequestInit = {}): Promise<Response> {
  return app.fetch(
    new Request(`${WS_TEST_ORIGIN}/api/v1${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...CSRF,
        cookie: member.cookie,
        ...init.headers,
      },
    }),
    bindings,
    ctx,
  );
}

async function upload(
  member: TestActor,
  path: '/files' | '/documents',
  filename: string,
  bytes: Uint8Array | string,
  fields: Record<string, string> = {},
): Promise<Response> {
  const form = new FormData();
  const body = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  form.append('file', new File([body], filename));
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return app.fetch(
    new Request(`${WS_TEST_ORIGIN}/api/v1${path}`, {
      method: 'POST',
      body: form,
      headers: { ...CSRF, cookie: member.cookie },
    }),
    bindings,
    ctx,
  );
}

async function uploadFile(
  member: TestActor,
  filename: string,
  bytes: Uint8Array | string,
): Promise<FileDto> {
  const response = await upload(member, '/files', filename, bytes);
  expect(response.status).toBe(201);
  return FileDto.parse(await response.json());
}

async function uploadDocument(
  member: TestActor,
  filename: string,
  bytes: Uint8Array | string,
  fields: Record<string, string> = {},
): Promise<DocumentDto> {
  const response = await upload(member, '/documents', filename, bytes, fields);
  expect(response.status).toBe(201);
  return DocumentDto.parse(await response.json());
}

async function projectFor(admin: TestActor, memberIds: string[]): Promise<string> {
  const response = await call(admin, '/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Attachments ${Date.now()} ${run}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return IdResponse.parse(await response.json()).id;
}

async function createChannel(owner: TestActor, name: string): Promise<string> {
  const response = await call(owner, '/channels', {
    method: 'POST',
    body: JSON.stringify({ kind: 'workspace', name: `${name} ${Date.now()} ${run}` }),
  });
  expect(response.status).toBe(201);
  return IdResponse.parse(await response.json()).id;
}

async function join(member: TestActor, channelId: string): Promise<void> {
  expect((await call(member, `/channels/${channelId}/join`, { method: 'POST' })).status).toBe(200);
}

async function createDm(a: TestActor, b: TestActor): Promise<string> {
  const response = await call(a, '/dms', {
    method: 'POST',
    body: JSON.stringify({ userId: b.id }),
  });
  expect([200, 201]).toContain(response.status);
  return IdResponse.parse(await response.json()).id;
}

async function send(
  member: TestActor,
  channelId: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  return call(member, `/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      clientMsgId: `attach-${Date.now()}-${run}-${Math.random()}`,
      ...payload,
    }),
  });
}

async function sendMessage(
  member: TestActor,
  channelId: string,
  payload: Record<string, unknown>,
): Promise<MessageDto> {
  const response = await send(member, channelId, payload);
  expect(response.status).toBe(201);
  return MessageDto.parse(await response.json());
}

describe('chat attachments', () => {
  it('attaches sender-owned uploads, hydrates DTOs and serves them to channel members', async () => {
    const owner = await actor();
    const member = await actor();
    const outsider = await actor();
    const channelId = await createChannel(owner, 'Attachments');
    await join(member, channelId);

    const image = await uploadFile(owner, 'photo.png', PNG);
    const text = await uploadFile(owner, 'notes.txt', 'hello');

    const message = await sendMessage(owner, channelId, {
      body: '',
      attachmentFileIds: [image.id, text.id],
    });
    expect(message.attachments).toEqual([
      {
        fileId: image.id,
        name: 'photo.png',
        mimeType: 'image/png',
        sizeBytes: PNG.length,
        previewable: true,
      },
      {
        fileId: text.id,
        name: 'notes.txt',
        mimeType: 'text/plain',
        sizeBytes: 5,
        previewable: false,
      },
    ]);

    const rows = await db
      .select()
      .from(messageAttachments)
      .where(eq(messageAttachments.messageId, message.id));
    expect(rows.map((row) => [row.fileId, row.position, row.documentId]).sort()).toEqual(
      [
        [image.id, 0, null],
        [text.id, 1, null],
      ].sort(),
    );

    const edited = await call(owner, `/messages/${message.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ body: 'caption' }),
    });
    expect(edited.status).toBe(200);
    expect(MessageDto.parse(await edited.json()).attachments).toEqual(message.attachments);

    const history = await call(member, `/channels/${channelId}/messages`);
    expect(history.status).toBe(200);
    const page = MessagePage.parse(await history.json());
    expect(page.items.find((item) => item.id === message.id)?.attachments).toEqual(
      message.attachments,
    );

    expect((await call(member, `/files/${image.id}/download`)).status).toBe(200);
    expect((await call(member, `/files/${image.id}/preview`)).status).toBe(200);
    expect((await call(member, `/files/${text.id}/preview`)).status).toBe(415);
    expect((await call(outsider, `/files/${image.id}/download`)).status).toBe(404);
  });

  it('rejects another user upload, an already-attached file and a document file', async () => {
    const owner = await actor();
    const other = await actor();
    const channelId = await createChannel(owner, 'Rejects');
    await join(other, channelId);

    const foreign = await uploadFile(other, 'foreign.txt', 'not yours');
    const denied = await send(owner, channelId, { body: 'x', attachmentFileIds: [foreign.id] });
    expect(denied.status).toBe(404);

    const own = await uploadFile(owner, 'mine.txt', 'mine');
    await sendMessage(owner, channelId, { body: 'first', attachmentFileIds: [own.id] });

    const again = await send(owner, channelId, { body: 'second', attachmentFileIds: [own.id] });
    expect(again.status).toBe(422);

    const duplicateIds = await send(owner, channelId, {
      body: 'third',
      attachmentFileIds: [own.id, own.id],
    });
    expect(duplicateIds.status).toBe(422);

    const document = await uploadDocument(owner, 'doc.txt', 'doc');
    const viaRawFile = await send(owner, channelId, {
      body: 'fourth',
      attachmentFileIds: [document.fileId],
    });
    expect(viaRawFile.status).toBe(422);

    const page = MessagePage.parse(
      await (await call(owner, `/channels/${channelId}/messages`)).json(),
    );
    expect(page.items.map((item) => item.body)).toEqual(['first']);
  });

  it('caps files plus shared documents at ten', async () => {
    const author = await actor();
    const recipient = await actor();
    const dmId = await createDm(author, recipient);

    const fileIds: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      fileIds.push((await uploadFile(author, `file-${index}.txt`, `file ${index}`)).id);
    }
    const documentIds: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      documentIds.push((await uploadDocument(author, `doc-${index}.txt`, `doc ${index}`)).id);
    }

    const response = await send(author, dmId, {
      body: '',
      attachmentFileIds: fileIds,
      shareDocumentIds: documentIds,
    });
    expect(response.status).toBe(422);
  });

  it('rejects document sharing outside a DM and documents the sender cannot read', async () => {
    const author = await actor();
    const other = await actor();
    const channelId = await createChannel(author, 'No shares');
    await join(other, channelId);

    const ownDocument = await uploadDocument(author, 'own.txt', 'own');
    const outsideDm = await send(author, channelId, {
      body: '',
      shareDocumentIds: [ownDocument.id],
    });
    expect(outsideDm.status).toBe(422);

    const otherDocument = await uploadDocument(other, 'theirs.txt', 'theirs');
    const dmId = await createDm(author, other);
    const unreadable = await send(author, dmId, {
      body: '',
      shareDocumentIds: [otherDocument.id],
    });
    expect(unreadable.status).toBe(404);
  });

  it('shares a private document into a DM, keeps it private, survives document deletion and revokes on message deletion', async () => {
    const admin = await actor('admin');
    const author = await actor();
    const recipient = await actor();
    const outsider = await actor();
    const adminOutside = await actor('admin');
    const projectId = await projectFor(admin, [author.id]);

    const document = await uploadDocument(author, 'plan.txt', 'private plan', {
      projectId,
      visibility: 'private',
    });
    const dmId = await createDm(author, recipient);

    const message = await sendMessage(author, dmId, {
      body: '',
      shareDocumentIds: [document.id],
    });
    expect(message.attachments).toEqual([
      {
        fileId: document.fileId,
        name: 'plan.txt',
        mimeType: 'text/plain',
        sizeBytes: 'private plan'.length,
        previewable: false,
      },
    ]);

    const attachment = await db
      .select()
      .from(messageAttachments)
      .where(eq(messageAttachments.messageId, message.id))
      .get();
    expect(attachment).toMatchObject({ fileId: document.fileId, documentId: document.id });

    const storedDocument = await db
      .select()
      .from(documents)
      .where(eq(documents.id, document.id))
      .get();
    expect(storedDocument).toMatchObject({ visibility: 'private', projectId, deletedAt: null });

    expect((await call(recipient, `/files/${document.fileId}/download`)).status).toBe(200);
    expect((await call(recipient, `/documents/${document.id}`)).status).toBe(404);
    expect((await call(recipient, `/documents/${document.id}/download`)).status).toBe(404);
    expect((await call(outsider, `/files/${document.fileId}/download`)).status).toBe(404);
    expect((await call(adminOutside, `/files/${document.fileId}/download`)).status).toBe(404);
    expect((await call(author, `/documents/${document.id}`)).status).toBe(200);

    expect((await call(author, `/documents/${document.id}`, { method: 'DELETE' })).status).toBe(
      204,
    );
    expect((await call(recipient, `/documents/${document.id}`)).status).toBe(404);
    expect((await call(recipient, `/files/${document.fileId}/download`)).status).toBe(200);

    expect((await call(author, `/messages/${message.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await call(recipient, `/files/${document.fileId}/download`)).status).toBe(404);
    expect((await call(recipient, `/files/${document.fileId}/preview`)).status).toBe(404);

    const page = MessagePage.parse(await (await call(author, `/channels/${dmId}/messages`)).json());
    expect(page.items.find((item) => item.id === message.id)?.attachments).toEqual([]);
  });

  it('keeps attached files through the orphan sweep', async () => {
    const owner = await actor();
    const channelId = await createChannel(owner, 'Orphans');
    const file = await uploadFile(owner, 'keep.txt', 'keep me');
    await sendMessage(owner, channelId, { body: '', attachmentFileIds: [file.id] });

    const old = Date.now() - 25 * 60 * 60 * 1000;
    await db.update(files).set({ createdAt: old }).where(eq(files.id, file.id)).run();

    await deleteOrphanFiles(bindings);

    const row = await db.select().from(files).where(eq(files.id, file.id)).get();
    expect(row?.deletedAt).toBeNull();
    expect(await bindings.FILES.head(row?.r2Key ?? '')).not.toBeNull();
  });

  it('rejects dangerous types and oversized uploads on /files', async () => {
    const owner = await actor();

    const html = await upload(owner, '/files', 'page.html', '<html><body>x</body></html>');
    expect(html.status).toBe(415);

    const huge = await upload(owner, '/files', 'huge.bin', new Uint8Array(MAX_UPLOAD_BYTES + 1));
    expect(huge.status).toBe(413);
  }, 60_000);

  it('accepts attachments over the WebSocket send frame', async () => {
    const owner = await actor();
    const member = await actor();
    const channelId = await createChannel(owner, 'Socket attachments');
    await join(member, channelId);
    const file = await uploadFile(owner, 'socket.txt', 'socket file');

    const client = await connectWebSocket({ cookie: owner.cookie });
    clients.push(client);
    await client.waitFor('ready');

    client.send({
      t: 'message.send',
      id: 'attach-send',
      channelId,
      clientMsgId: `ws-attach-${Date.now()}`,
      body: '',
      attachmentFileIds: [file.id],
    });
    const ack = await client.waitFor('ack', { predicate: (frame) => frame.id === 'attach-send' });
    expect(ack.ok).toBe(true);
    const created = MessageDto.parse(ack.data);
    expect(created.attachments).toEqual([
      {
        fileId: file.id,
        name: 'socket.txt',
        mimeType: 'text/plain',
        sizeBytes: 'socket file'.length,
        previewable: false,
      },
    ]);

    const page = MessagePage.parse(
      await (await call(member, `/channels/${channelId}/messages`)).json(),
    );
    expect(page.items.find((item) => item.id === created.id)?.attachments).toEqual(
      created.attachments,
    );
  });
});
