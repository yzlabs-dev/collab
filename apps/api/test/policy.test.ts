import type { Actor } from '../src/policy/project';
import {
  assertProjectWritable,
  canAccessProject,
  canDelete,
  canEdit,
  canPublish,
  canRead,
  isAdmin,
  notFoundUnless,
  requireAdmin,
  type ScopedItem,
} from '../src/policy';
import { describe, expect, it } from 'vitest';

const admin: Actor = { id: 'admin', role: 'admin' };
const author: Actor = { id: 'author', role: 'member' };
const member: Actor = { id: 'member', role: 'member' };
const outsider: Actor = { id: 'outsider', role: 'member' };

function item(overrides: Partial<ScopedItem> = {}): ScopedItem {
  return {
    kind: 'task',
    projectId: 'p1',
    visibility: 'public',
    createdBy: 'author',
    deletedAt: null,
    ...overrides,
  };
}

describe('guards', () => {
  it('maps inaccessible resources to 404 and non-admins to 403', () => {
    expect(() => notFoundUnless(true)).not.toThrow();
    expect(() => notFoundUnless(false)).toThrow(/not found/i);
    expect(() => requireAdmin(admin)).not.toThrow();
    expect(() => requireAdmin(member)).toThrow(/not allowed/i);
    expect(isAdmin(admin)).toBe(true);
    expect(isAdmin(member)).toBe(false);
  });
});

describe('project access', () => {
  it('grants admins and assigned members only', () => {
    expect(canAccessProject(admin, false)).toBe(true);
    expect(canAccessProject(member, true)).toBe(true);
    expect(canAccessProject(outsider, false)).toBe(false);
  });

  it('rejects writes to archived projects with project_archived', () => {
    expect(() => assertProjectWritable({ status: 'active' })).not.toThrow();
    expect(() => assertProjectWritable({ status: 'archived' })).toThrow(/archived/i);
  });
});

describe('canRead', () => {
  it('personal items belong to their author only', () => {
    const personal = item({ projectId: null, visibility: 'private' });
    expect(canRead(author, personal, false)).toBe(true);
    expect(canRead(admin, personal, false)).toBe(false);
  });

  it('public project items require project access', () => {
    expect(canRead(member, item(), true)).toBe(true);
    expect(canRead(outsider, item(), false)).toBe(false);
    expect(canRead(admin, item(), true)).toBe(true);
  });

  it('private project items are author-only, even for admins', () => {
    const priv = item({ visibility: 'private' });
    expect(canRead(author, priv, true)).toBe(true);
    expect(canRead(member, priv, true)).toBe(false);
    expect(canRead(admin, priv, true)).toBe(false);
  });

  it('a removed member loses access even to their own private items', () => {
    expect(canRead(author, item({ visibility: 'private' }), false)).toBe(false);
    expect(canRead(author, item({ projectId: null }), false)).toBe(true);
  });

  it('deleted items are unreadable', () => {
    expect(canRead(author, item({ deletedAt: 1 }), true)).toBe(false);
  });
});

describe('canEdit', () => {
  it('allows project members to edit public tasks, milestones and notes', () => {
    for (const kind of ['task', 'milestone', 'note'] as const) {
      expect(canEdit(member, item({ kind }), true)).toBe(true);
    }
  });

  it('limits public documents and calendar events to creator or admin', () => {
    expect(canEdit(member, item({ kind: 'document' }), true)).toBe(false);
    expect(canEdit(member, item({ kind: 'calendar_event' }), true)).toBe(false);
    expect(canEdit(author, item({ kind: 'document' }), true)).toBe(true);
    expect(canEdit(admin, item({ kind: 'calendar_event' }), true)).toBe(true);
  });

  it('private and personal items are author-only', () => {
    expect(canEdit(member, item({ visibility: 'private' }), true)).toBe(false);
    expect(canEdit(author, item({ visibility: 'private' }), true)).toBe(true);
    expect(canEdit(author, item({ projectId: null }), false)).toBe(true);
    expect(canEdit(admin, item({ projectId: null }), false)).toBe(false);
  });
});

describe('canDelete', () => {
  it('allows the author on public items and admins too; other members cannot', () => {
    expect(canDelete(author, item(), true)).toBe(true);
    expect(canDelete(admin, item(), true)).toBe(true);
    expect(canDelete(member, item(), true)).toBe(false);
  });

  it('private and personal items are author-only', () => {
    expect(canDelete(author, item({ visibility: 'private' }), true)).toBe(true);
    expect(canDelete(admin, item({ visibility: 'private' }), true)).toBe(false);
    expect(canDelete(member, item({ projectId: null }), false)).toBe(false);
  });
});

describe('canPublish', () => {
  it('only the author can move private to public', () => {
    expect(canPublish(author, item({ visibility: 'private' }), 'public')).toBe(true);
    expect(canPublish(member, item({ visibility: 'private' }), 'public')).toBe(false);
    expect(canPublish(author, item({ visibility: 'public' }), 'public')).toBe(false);
    expect(canPublish(author, item({ visibility: 'private' }), 'private')).toBe(false);
  });
});
