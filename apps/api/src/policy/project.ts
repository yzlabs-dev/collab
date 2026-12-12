import type { Role } from '@collab/shared';

export interface Actor {
  id: string;
  role: Role;
}

/** Admins access every project; members only assigned projects. */
export function canAccessProject(actor: Actor, isMember: boolean): boolean {
  return actor.role === 'admin' || isMember;
}

/** Clears the admin-only guard used by create/edit/archive and membership routes. */
export function isAdmin(actor: Actor): boolean {
  return actor.role === 'admin';
}
