import {
  SEARCH_HIGHLIGHT_CLOSE,
  SEARCH_HIGHLIGHT_OPEN,
  SEARCH_TYPES,
  SearchResponse,
  type SearchHitDto,
  type SearchType,
} from '@collab/shared';
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app';
import { createDb } from '../src/db/client';
import type { Env } from '../src/env';
import { createSession } from '../src/services/sessions';
import { makeUser } from './factories/users';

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

interface Actor {
  id: string;
  cookie: string | null;
}

let run = 0;

async function makeActor(role: 'admin' | 'member'): Promise<Actor> {
  run += 1;
  const user = await makeUser(db, {
    email: `search-${role}-${Date.now()}-${run}@example.com`,
    role,
  });
  const { token } = await createSession(db, user, new Request(origin));
  return { id: user.id, cookie: `session=${token}` };
}

const anon: Actor = { id: '', cookie: null };

async function call(actor: Actor, path: string, init: RequestInit = {}): Promise<Response> {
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

async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

async function createProject(
  owner: Actor,
  name: string,
  memberIds: string[],
): Promise<{ id: string; name: string }> {
  const response = await call(owner, '/projects', {
    method: 'POST',
    body: JSON.stringify({ name, memberIds }),
  });
  expect(response.status).toBe(201);
  return json(response);
}

async function createNote(actor: Actor, body: Record<string, unknown>): Promise<{ id: string }> {
  const response = await call(actor, '/notes', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return json(response);
}

async function createTask(actor: Actor, body: Record<string, unknown>): Promise<{ id: string }> {
  const response = await call(actor, '/tasks', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(201);
  return json(response);
}

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

async function createDocument(
  actor: Actor,
  name: string,
  fields: Record<string, string> = {},
): Promise<{ id: string }> {
  const form = new FormData();
  form.append('file', new File([PNG], `${name}.png`));
  form.append('name', name);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  const response = await app.fetch(
    new Request(`${origin}/api/v1/documents`, {
      method: 'POST',
      body: form,
      headers: { origin, cookie: actor.cookie ?? '', 'x-requested-with': 'collab' },
    }),
    bindings as unknown as Env,
    ctx,
  );
  expect(response.status).toBe(201);
  return json(response);
}

async function createChannel(owner: Actor, name: string): Promise<string> {
  const response = await call(owner, '/channels', {
    method: 'POST',
    body: JSON.stringify({ kind: 'workspace', name }),
  });
  expect(response.status).toBe(201);
  return (await json<{ id: string }>(response)).id;
}

async function joinChannel(actor: Actor, channelId: string): Promise<void> {
  const response = await call(actor, `/channels/${channelId}/join`, { method: 'POST' });
  expect(response.status).toBe(200);
}

async function sendMessage(actor: Actor, channelId: string, body: string): Promise<string> {
  const response = await call(actor, `/channels/${channelId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ clientMsgId: `search-${Date.now()}-${run}-${Math.random()}`, body }),
  });
  expect([200, 201]).toContain(response.status);
  return (await json<{ id: string }>(response)).id;
}

interface SearchOptions {
  types?: SearchType[];
  projectId?: string;
  limit?: number;
}

async function searchAs(
  actor: Actor,
  q: string,
  options: SearchOptions = {},
): Promise<SearchResponse> {
  const params = new URLSearchParams({ q });
  if (options.types) params.set('types', options.types.join(','));
  if (options.projectId) params.set('projectId', options.projectId);
  if (options.limit) params.set('limit', String(options.limit));
  const response = await call(actor, `/search?${params.toString()}`);
  expect(response.status, `search ${q} as ${actor.id}`).toBe(200);
  return SearchResponse.parse(await response.json());
}

function groupIds(response: SearchResponse, type: SearchType): string[] {
  return response.groups.find((group) => group.type === type)?.items.map((item) => item.id) ?? [];
}

function allIds(response: SearchResponse): string[] {
  return response.groups.flatMap((group) => group.items.map((item) => item.id));
}

function hit(response: SearchResponse, type: SearchType, id: string): SearchHitDto {
  const item = response.groups
    .find((group) => group.type === type)
    ?.items.find((entry) => entry.id === id);
  if (!item) throw new Error(`missing ${type} hit ${id}`);
  return item;
}

describe('global search', () => {
  it('returns the same grouped shape for every requested type', async () => {
    const author = await makeActor('member');
    const response = await searchAs(author, 'zzzz-no-such-text', { limit: 5 });

    expect(response.groups.map((group) => group.type)).toEqual([...SEARCH_TYPES]);
    expect(response.total).toBe(0);
    for (const group of response.groups) {
      expect(group.items).toEqual([]);
    }
  });

  it('applies the permission matrix across every type', async () => {
    const admin = await makeActor('admin');
    const author = await makeActor('member');
    const peer = await makeActor('member');
    const outsider = await makeActor('member');

    const stamp = `${Date.now()}-${run}`;
    const token = `searchtoken${stamp.replaceAll('-', '')}`;
    const projectName = `Searchable project ${token}`;
    const project = await createProject(admin, projectName, [author.id, peer.id]);

    // A second accessible project proves the project filter later.
    const otherProject = await createProject(admin, `Other ${token}`, [author.id]);

    const publicTask = await createTask(author, {
      projectId: project.id,
      title: `Public task ${token}`,
      description: 'Visible to every project member',
    });
    const privateTask = await createTask(author, {
      projectId: project.id,
      title: `Private task ${token}`,
      visibility: 'private',
    });
    const personalTask = await createTask(author, {
      title: `Personal task ${token}`,
      visibility: 'private',
    });

    const publicNote = await createNote(author, {
      projectId: project.id,
      title: `Public note ${token}`,
      bodyMd: 'Visible note body',
    });
    const privateNote = await createNote(author, {
      projectId: project.id,
      title: `Private note ${token}`,
      bodyMd: 'Secret note body',
      visibility: 'private',
    });
    const personalNote = await createNote(author, {
      title: `Personal note ${token}`,
      bodyMd: 'My own note body',
    });

    const publicDocument = await createDocument(author, `public ${token}`, {
      projectId: project.id,
      visibility: 'public',
    });
    const privateDocument = await createDocument(author, `private ${token}`, {
      projectId: project.id,
      visibility: 'private',
    });
    const personalDocument = await createDocument(author, `personal ${token}`, {
      visibility: 'private',
    });

    const noteInOtherProject = await createNote(admin, {
      projectId: otherProject.id,
      title: `Other note ${token}`,
      bodyMd: 'Elsewhere',
    });

    const channelId = await createChannel(author, `Search channel ${token}`);
    const messageId = await sendMessage(author, channelId, `Message body ${token}`);

    const authorResult = await searchAs(author, token, { limit: 25 });
    expect(authorResult.groups.map((group) => group.type)).toEqual([...SEARCH_TYPES]);
    expect(groupIds(authorResult, 'projects')).toContain(project.id);
    expect(groupIds(authorResult, 'projects')).toContain(otherProject.id);
    expect(groupIds(authorResult, 'tasks')).toEqual(
      expect.arrayContaining([publicTask.id, privateTask.id, personalTask.id]),
    );
    expect(groupIds(authorResult, 'notes')).toEqual(
      expect.arrayContaining([
        publicNote.id,
        privateNote.id,
        personalNote.id,
        noteInOtherProject.id,
      ]),
    );
    expect(groupIds(authorResult, 'documents')).toEqual(
      expect.arrayContaining([publicDocument.id, privateDocument.id, personalDocument.id]),
    );
    expect(groupIds(authorResult, 'messages')).toEqual([messageId]);

    const peerBeforeJoin = await searchAs(peer, token, { limit: 25 });
    expect(groupIds(peerBeforeJoin, 'projects')).toEqual([project.id]);
    expect(groupIds(peerBeforeJoin, 'tasks')).toContain(publicTask.id);
    expect(groupIds(peerBeforeJoin, 'tasks')).not.toContain(privateTask.id);
    expect(groupIds(peerBeforeJoin, 'tasks')).not.toContain(personalTask.id);
    expect(groupIds(peerBeforeJoin, 'notes')).toContain(publicNote.id);
    expect(groupIds(peerBeforeJoin, 'notes')).not.toContain(privateNote.id);
    expect(groupIds(peerBeforeJoin, 'notes')).not.toContain(personalNote.id);
    expect(groupIds(peerBeforeJoin, 'documents')).toContain(publicDocument.id);
    expect(groupIds(peerBeforeJoin, 'documents')).not.toContain(privateDocument.id);
    expect(groupIds(peerBeforeJoin, 'documents')).not.toContain(personalDocument.id);
    expect(groupIds(peerBeforeJoin, 'messages')).toEqual([]);

    await joinChannel(peer, channelId);
    const peerAfterJoin = await searchAs(peer, token, { limit: 25 });
    expect(groupIds(peerAfterJoin, 'messages')).toEqual([messageId]);

    const adminResult = await searchAs(admin, token, { limit: 25 });
    expect(groupIds(adminResult, 'projects')).toEqual(
      expect.arrayContaining([project.id, otherProject.id]),
    );
    expect(groupIds(adminResult, 'tasks')).toContain(publicTask.id);
    expect(groupIds(adminResult, 'tasks')).not.toContain(privateTask.id);
    expect(groupIds(adminResult, 'tasks')).not.toContain(personalTask.id);
    expect(groupIds(adminResult, 'notes')).toContain(publicNote.id);
    expect(groupIds(adminResult, 'notes')).not.toContain(privateNote.id);
    expect(groupIds(adminResult, 'notes')).not.toContain(personalNote.id);
    expect(groupIds(adminResult, 'documents')).toContain(publicDocument.id);
    expect(groupIds(adminResult, 'documents')).not.toContain(privateDocument.id);
    expect(groupIds(adminResult, 'messages')).toEqual([]);

    const outsiderResult = await searchAs(outsider, token, { limit: 25 });
    expect(outsiderResult.total).toBe(0);
    expect(allIds(outsiderResult)).toEqual([]);

    const anonResponse = await call(anon, `/search?q=${encodeURIComponent(token)}`);
    expect(anonResponse.status).toBe(401);
  });

  it('filters by type, project and per-type limit', async () => {
    const admin = await makeActor('admin');
    const author = await makeActor('member');
    const stamp = `${Date.now()}-${run}`;
    const token = `filtertoken${stamp.replaceAll('-', '')}`;
    const project = await createProject(admin, `Filter project ${token}`, [author.id]);
    const other = await createProject(admin, `Other filter ${token}`, [author.id]);

    const notes = [];
    for (let index = 0; index < 3; index += 1) {
      notes.push(
        await createNote(author, { projectId: project.id, title: `Note ${index} ${token}` }),
      );
    }
    const otherNote = await createNote(author, {
      projectId: other.id,
      title: `Other note ${token}`,
    });

    const limited = await searchAs(author, token, { types: ['notes'], limit: 2 });
    expect(limited.groups.map((group) => group.type)).toEqual(['notes']);
    expect(limited.groups[0]?.items).toHaveLength(2);

    const projectScoped = await searchAs(author, token, {
      types: ['projects', 'notes'],
      projectId: project.id,
      limit: 25,
    });
    expect(groupIds(projectScoped, 'projects')).toEqual([project.id]);
    const scopedNoteIds = groupIds(projectScoped, 'notes');
    expect(scopedNoteIds).toHaveLength(3);
    for (const note of notes) expect(scopedNoteIds).toContain(note.id);
    expect(scopedNoteIds).not.toContain(otherNote.id);
  });

  it('prefix-matches the last token', async () => {
    const author = await makeActor('member');
    const token = `prefixmatch${Date.now()}${run}`;
    const note = await createNote(author, { title: `Pre ${token}`, bodyMd: 'body' });

    const response = await searchAs(author, token.slice(0, 12), { types: ['notes'] });
    expect(groupIds(response, 'notes')).toContain(note.id);
  });

  it('never errors or leaks operators for punctuation-heavy queries', async () => {
    const author = await makeActor('member');
    await createNote(author, {
      title: 'Fuzz fixture alpha',
      bodyMd: 'alpha near beta AND gamma OR delta NOT epsilon',
    });

    const fixed = [
      'a"',
      'a*',
      'a:',
      'a-',
      '"*',
      'NEAR',
      'NEAR(alpha)',
      'alpha AND beta',
      'alpha OR',
      'NOT alpha',
      'alpha*',
      'alpha:beta',
      'alpha-beta',
      'a"b*c:d-e',
      '100%_like\\',
      '(alpha)',
      '^alpha',
      'alpha > beta',
      '""',
      '***',
      '--',
      '-\u0001-',
      'éñçø alpha',
    ];
    for (const q of fixed) {
      expect(q.trim().length, q).toBeGreaterThanOrEqual(2);
      const response = await searchAs(author, q, { limit: 3 });
      expect(response.groups).toHaveLength(5);
    }

    // Deterministic property-style fuzz: random punctuation around a word.
    const alphabet = 'ab"*:()-^%_\\/+{}[]|!?.,;~`\'NEAR AND OR NOT 0123456789';
    let seed = 7;
    const random = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    for (let index = 0; index < 60; index += 1) {
      let q = 'alpha ';
      const length = 1 + Math.floor(random() * 24);
      for (let character = 0; character < length; character += 1) {
        q += alphabet[Math.floor(random() * alphabet.length)];
      }
      const response = await searchAs(author, q.slice(0, 200), { limit: 3 });
      expect(response.groups.map((group) => group.type)).toEqual([...SEARCH_TYPES]);
    }

    const after = await searchAs(author, 'alpha', { types: ['notes'] });
    expect(after.total).toBeGreaterThan(0);
  });

  it('escapes snippets and uses non-HTML highlight markers', async () => {
    const author = await makeActor('member');
    const token = `highlighttoken${Date.now()}${run}`;
    const note = await createNote(author, {
      title: `Highlight ${token}`,
      bodyMd:
        'Before <img src=x onerror="alert(1)"> and <mark>literal</mark> after onerror payload',
    });

    const response = await searchAs(author, 'onerror', { types: ['notes'] });
    const item = hit(response, 'notes', note.id);
    expect(item.snippet).toContain('&lt;img');
    expect(item.snippet).not.toContain('<img');
    expect(item.snippet).not.toContain('<mark>');
    expect(item.snippet).not.toContain('</mark>');
    expect(item.snippet).toContain(SEARCH_HIGHLIGHT_OPEN);
    expect(item.snippet).toContain(SEARCH_HIGHLIGHT_CLOSE);
    expect(JSON.stringify(response)).not.toContain('<img');
  });

  it('rejects queries shorter than two characters before searching', async () => {
    const author = await makeActor('member');
    for (const q of ['', 'a', '%']) {
      const response = await call(author, `/search?q=${encodeURIComponent(q)}`);
      expect(response.status).toBe(422);
    }
  });
});
