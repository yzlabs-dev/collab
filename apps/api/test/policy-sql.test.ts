import { env } from 'cloudflare:test';
import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { createDb } from '../src/db/client';
import type { Env } from '../src/env';
import { canRead, type ScopedItem } from '../src/policy';
import { projectAccessSql, scopedReadSql } from '../src/policy/sql';
import { makeUser } from './factories';

const bindings = env as unknown as Env;
const db = createDb(bindings.DB);
const d1 = bindings.DB;

const admin = { id: 'u-admin', role: 'admin' as const };
const author = { id: 'u-author', role: 'member' as const };
const member = { id: 'u-member', role: 'member' as const };
const outsider = { id: 'u-outsider', role: 'member' as const };

beforeAll(async () => {
  await d1.batch([
    d1.prepare(
      'CREATE TABLE fixture_items (id TEXT PRIMARY KEY, project_id TEXT, visibility TEXT NOT NULL, created_by TEXT NOT NULL, deleted_at INTEGER)',
    ),
    d1.prepare(
      "INSERT INTO users (id, email, name, role, status, timezone, created_at, updated_at) VALUES ('u-admin', 'policy-admin@example.com', 'Admin', 'admin', 'active', 'UTC', 1, 1), ('u-author', 'policy-author@example.com', 'Author', 'member', 'active', 'UTC', 1, 1), ('u-member', 'policy-member@example.com', 'Member', 'member', 'active', 'UTC', 1, 1), ('u-outsider', 'policy-outsider@example.com', 'Outsider', 'member', 'active', 'UTC', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO projects (id, name, description, status, created_by, created_at, updated_at) VALUES ('p1', 'P1', '', 'active', 'u-author', 1, 1)",
    ),
    d1.prepare(
      "INSERT INTO project_members (project_id, user_id, added_by, added_at) VALUES ('p1', 'u-author', 'u-author', 1), ('p1', 'u-member', 'u-author', 1)",
    ),
    d1.prepare(
      "INSERT INTO fixture_items (id, project_id, visibility, created_by, deleted_at) VALUES ('public-by-author', 'p1', 'public', 'u-author', NULL), ('private-by-author', 'p1', 'private', 'u-author', NULL), ('personal', NULL, 'private', 'u-author', NULL), ('deleted', 'p1', 'public', 'u-author', 5)",
    ),
  ]);
});

async function readableIds(actor: { id: string; role: 'admin' | 'member' }) {
  const adminFlag = actor.role === 'admin';
  const rows = await db.all<{ id: string }>(
    sql`select id from fixture_items x where ${scopedReadSql(actor.id, adminFlag, {
      projectId: sql`x.project_id`,
      visibility: sql`x.visibility`,
      createdBy: sql`x.created_by`,
      deletedAt: sql`x.deleted_at`,
    })} order by id`,
  );
  return rows.map((row) => row.id);
}

async function pureReadable(actor: { id: string; role: 'admin' | 'member' }) {
  const projectAccess = await db.all<{ ok: number }>(
    sql`select 1 as ok from projects p where p.id = 'p1' and ${projectAccessSql(actor.id, actor.role === 'admin', sql`p.id`)}`,
  );
  const items = await db.all<{
    id: string;
    project_id: string | null;
    visibility: 'private' | 'public';
    created_by: string;
    deleted_at: number | null;
  }>(sql`select * from fixture_items x order by id`);

  return items
    .filter((row) => {
      const item: ScopedItem = {
        kind: 'task',
        projectId: row.project_id,
        visibility: row.visibility,
        createdBy: row.created_by,
        deletedAt: row.deleted_at,
      };
      return canRead(actor, item, projectAccess.length > 0);
    })
    .map((row) => row.id);
}

describe('canonical SQL predicates agree with pure policy', () => {
  it('matches canRead for admins, members, authors and outsiders', async () => {
    for (const actor of [admin, author, member, outsider]) {
      expect(await readableIds(actor)).toEqual(await pureReadable(actor));
    }
  });

  it("never exposes another user's private or personal item", async () => {
    expect(await readableIds(member)).toEqual(['public-by-author']);
    expect(await readableIds(admin)).toEqual(['public-by-author']);
    expect(await readableIds(author)).toEqual([
      'personal',
      'private-by-author',
      'public-by-author',
    ]);
  });
});

// Keep makeUser imported for fixtures added by later tasks in this file.
void makeUser;
