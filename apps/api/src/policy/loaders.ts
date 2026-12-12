import { AppError } from '@collab/shared';
import type { ProjectRow } from '../db/schema';
import type { Actor } from './project';

/** 404 (not 403) for anything the actor cannot see. */
export function notFoundUnless(condition: boolean): void {
  if (!condition) {
    throw new AppError('not_found');
  }
}

/** Archived projects are read-only except for the unarchive action. */
export function assertProjectWritable(project: Pick<ProjectRow, 'status'>): void {
  if (project.status === 'archived') {
    throw new AppError('project_archived');
  }
}

export function requireAdmin(actor: Actor): void {
  if (actor.role !== 'admin') {
    throw new AppError('forbidden');
  }
}
