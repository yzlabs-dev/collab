import { ApiRequestError } from '$lib/api/json';

/** User-facing message for note and folder API failures. */
export function noteErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiRequestError)) return fallback;
  switch (error.code) {
    case 'name_taken':
      return 'A folder with that name already exists here.';
    case 'folder_not_empty':
      return 'This folder is not empty. Move or delete its notes and subfolders first.';
    case 'project_archived':
      return 'This project is archived, so it is read-only.';
    case 'version_conflict':
      return 'This note changed since you loaded it. Reload the list and try again.';
    case 'forbidden':
      return 'You cannot change this item.';
    case 'not_found':
      return 'This item no longer exists.';
    default:
      return error.message || fallback;
  }
}
