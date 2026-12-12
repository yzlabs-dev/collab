import { DocumentDto, FileDto, MessageDto } from '@collab/shared';
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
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
const IdResponse = z.object({ id: z.string() });

type Actor = { id: string; role: 'admin' | 'member'; cookie: string };

let run = 0;

async function makeActor(role: 'admin' | 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `perm-attach-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, role, cookie: `session=${token}` };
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

async function upload(
  actor: Actor,
  path: '/files' | '/documents',
  filename: string,
  fields: Record<string, string> = {},
) {
  const form = new FormData();
  form.append('file', new File([new TextEncoder().encode('secret body')], filename));
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return app.fetch(
    new Request(`${origin}/api/v1${path}`, {
      method: 'POST',
      body: form,
      headers: { origin, 'x-requested-with': 'collab', cookie: actor.cookie },
    }),
    bindings as unknown as Env,
    ctx,
  );
}

async function projectFor(admin: Actor, memberIds: string[]): Promise<string> {
  const response = await call(admin, '/projects', {
    method: 'POST',
    body: JSON.stringify({ name: `Attachment permissions ${Date.now()}`, memberIds }),
  });
  expect(response.status).toBe(201);
  return IdResponse.parse(await response.json()).id;
}

async function createChannel(owner: Actor): Promise<string> {
  const response = await call(owner, '/channels', {
    method: 'POST',
    body: JSON.stringify({ kind: 'workspace', name: `Attach perms ${Date.now()} ${run}` }),
  });
  expect(response.status).toBe(201);
  return IdResponse.parse(await response.json()).id;
}

async function createDm(a: Actor, b: Actor): Promise<string> {
  const response = await call(a, '/dms', {
    method: 'POST',
    body: JSON.stringify({ userId: b.id }),
  });
  expect([200, 201]).toContain(response.status);
  return IdResponse.parse(await response.json()).id;
}

async function send(
  actor: Actor,
  channelId: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  return call(actor, `/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ clientMsgId: `perm-attach-${Date.now()}-${Math.random()}`, ...payload }),
  });
}

describe('attachment permission matrix', () => {
  it('grants DM participants access through attachments only and revokes it on message deletion', async () => {
    const adminMember = await makeActor('admin');
    const adminOutside = await makeActor('admin');
    const memberA = await makeActor('member');
    const memberA2 = await makeActor('member');
    const memberB = await makeActor('member');
    const projectId = await projectFor(adminMember, [memberA.id, memberA2.id]);

    const documentResponse = await upload(memberA, '/documents', 'plan.txt', {
      projectId,
      visibility: 'private',
    });
    expect(documentResponse.status).toBe(201);
    const document = DocumentDto.parse(await documentResponse.json());

    const dmId = await createDm(memberA, memberB);
    const shared = await send(memberA, dmId, { body: '', shareDocumentIds: [document.id] });
    expect(shared.status).toBe(201);
    const sharedMessage = MessageDto.parse(await shared.json());
    expect(sharedMessage.attachments.map((item) => item.fileId)).toEqual([document.fileId]);

    // DM participants read the file; the private document itself stays 404.
    for (const participant of [memberA, memberB]) {
      expect((await call(participant, `/files/${document.fileId}/download`)).status).toBe(200);
    }
    for (const reader of [memberB, adminMember, memberA2]) {
      expect((await call(reader, `/documents/${document.id}`)).status).toBe(404);
      expect((await call(reader, `/documents/${document.id}/download`)).status).toBe(404);
    }

    // Non-participants never get the file, admins included.
    for (const outsider of [adminMember, adminOutside, memberA2]) {
      expect((await call(outsider, `/files/${document.fileId}/download`)).status).toBe(404);
    }

    expect(
      (await call(memberA, `/messages/${sharedMessage.id}`, { method: 'DELETE' })).status,
    ).toBe(204);
    for (const outsider of [memberB, memberA2, adminOutside]) {
      expect((await call(outsider, `/files/${document.fileId}/download`)).status).toBe(404);
    }
    // The uploader keeps access to their own file; the grant was to the DM.
    expect((await call(memberA, `/files/${document.fileId}/download`)).status).toBe(200);
  });

  it('keeps fresh uploads participant-only and rejects foreign, reused and non-DM shares', async () => {
    const owner = await makeActor('member');
    const participant = await makeActor('member');
    const outsider = await makeActor('member');
    const dmId = await createDm(owner, participant);

    const fresh = FileDto.parse(await (await upload(owner, '/files', 'fresh.txt')).json());
    const reply = await send(owner, dmId, {
      body: '',
      attachmentFileIds: [fresh.id],
    });
    expect(reply.status).toBe(201);
    expect((await call(participant, `/files/${fresh.id}/download`)).status).toBe(200);
    expect((await call(outsider, `/files/${fresh.id}/download`)).status).toBe(404);

    // The same upload cannot be attached twice.
    expect((await send(owner, dmId, { body: '', attachmentFileIds: [fresh.id] })).status).toBe(422);

    // Another user's upload is a 404, not a validation error.
    const foreign = FileDto.parse(
      await (await upload(participant, '/files', 'foreign.txt')).json(),
    );
    expect((await send(owner, dmId, { body: '', attachmentFileIds: [foreign.id] })).status).toBe(
      404,
    );

    // Documents cannot be shared outside a DM.
    const document = DocumentDto.parse(await (await upload(owner, '/documents', 'doc.txt')).json());
    expect((await call(participant, `/documents/${document.id}`)).status).toBe(404);
    const channelId = await createChannel(owner);
    expect(
      (await send(owner, channelId, { body: '', shareDocumentIds: [document.id] })).status,
    ).toBe(422);
  });
});
