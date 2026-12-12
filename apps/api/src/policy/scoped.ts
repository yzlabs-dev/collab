import type { Actor } from './project';

export type ScopedKind = 'task' | 'milestone' | 'note' | 'document' | 'calendar_event';

export interface ScopedItem {
  kind: ScopedKind;
  projectId: string | null;
  visibility: 'private' | 'public';
  createdBy: string;
  deletedAt: number | null;
}

/**
 * Read rule from AUTH_AND_PERMISSIONS §6.2 rule 2. `hasProjectAccess` must be
 * computed from the canonical SQL predicate for the item's project.
 */
export function canRead(actor: Actor, item: ScopedItem, hasProjectAccess: boolean): boolean {
  if (item.deletedAt !== null) return false;
  if (item.projectId === null) {
    return item.createdBy === actor.id;
  }
  return hasProjectAccess && (item.visibility === 'public' || item.createdBy === actor.id);
}

/** Edit rule per §6.2 rule 3 and the §7 matrix. */
export function canEdit(actor: Actor, item: ScopedItem, hasProjectAccess: boolean): boolean {
  if (!canRead(actor, item, hasProjectAccess)) return false;
  if (item.projectId === null || item.visibility === 'private') {
    return item.createdBy === actor.id;
  }
  if (item.kind === 'document') {
    return item.createdBy === actor.id || actor.role === 'admin';
  }
  if (item.kind === 'calendar_event') {
    return item.createdBy === actor.id || actor.role === 'admin';
  }
  return hasProjectAccess;
}

/** Delete rule per §6.2 rule 4: private/personal author; public author or admin. */
export function canDelete(actor: Actor, item: ScopedItem, hasProjectAccess: boolean): boolean {
  if (!canRead(actor, item, hasProjectAccess)) return false;
  if (item.projectId === null || item.visibility === 'private') {
    return item.createdBy === actor.id;
  }
  return item.createdBy === actor.id || actor.role === 'admin';
}

/** Only the author may publish, and only from private to public. */
export function canPublish(
  actor: Actor,
  item: ScopedItem,
  nextVisibility: 'private' | 'public',
): boolean {
  return (
    item.visibility === 'private' && nextVisibility === 'public' && item.createdBy === actor.id
  );
}
