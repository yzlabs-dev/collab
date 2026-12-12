import { ApiRequestError } from '$lib/api/json';

/** User-facing message for document and document-folder failures. */
export function documentErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiRequestError)) return fallback;
  switch (error.code) {
    case 'payload_too_large':
      return 'That file is larger than the 25 MB limit.';
    case 'unsupported_media_type':
      return 'This file type is blocked. Upload documents, images, PDFs or archives.';
    case 'name_taken':
      return 'A folder with that name already exists here.';
    case 'folder_not_empty':
      return 'This folder is not empty. Move or delete its documents and subfolders first.';
    case 'project_archived':
      return 'This project is archived, so it is read-only.';
    case 'forbidden':
      return 'You cannot change this item.';
    case 'not_found':
      return 'This item no longer exists.';
    case 'rate_limited':
      return 'Too many uploads. Wait a moment and try again.';
    case 'network':
      return 'Could not reach the server. Check your connection and try again.';
    default:
      return error.message || fallback;
  }
}
