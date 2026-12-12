import { apiJson, apiVoid } from '$lib/api/json';
import type {
  CreateFolderInput,
  CreateNoteInput,
  FolderDto,
  NoteDto,
  NoteListDto,
  UpdateFolderInput,
  UpdateNoteInput,
} from '@collab/shared';

const base = '/api/v1';

export interface NoteListFilters {
  scope: 'personal' | 'project';
  projectId?: string;
  folderId?: string | null;
  root?: boolean;
  q?: string;
  cursor?: string;
  limit?: number;
}

/** Folders and notes share one endpoint family (`API_SPEC.md` §9). */
export const notesApi = {
  folders(projectId?: string): Promise<FolderDto[]> {
    const params = new URLSearchParams({ kind: 'note' });
    if (projectId) params.set('projectId', projectId);
    return apiJson<FolderDto[]>(`${base}/folders?${params.toString()}`);
  },
  createFolder(input: CreateFolderInput): Promise<FolderDto> {
    return apiJson<FolderDto>(`${base}/folders`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updateFolder(id: string, input: UpdateFolderInput): Promise<FolderDto> {
    return apiJson<FolderDto>(`${base}/folders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  deleteFolder(id: string): Promise<void> {
    return apiVoid(`${base}/folders/${id}`, { method: 'DELETE' });
  },
  list(filters: NoteListFilters): Promise<NoteListDto> {
    const params = new URLSearchParams({ scope: filters.scope });
    if (filters.projectId) params.set('projectId', filters.projectId);
    if (filters.folderId) params.set('folderId', filters.folderId);
    if (filters.root) params.set('root', 'true');
    if (filters.q) params.set('q', filters.q);
    if (filters.cursor) params.set('cursor', filters.cursor);
    if (filters.limit) params.set('limit', String(filters.limit));
    return apiJson<NoteListDto>(`${base}/notes?${params.toString()}`);
  },
  get(id: string): Promise<NoteDto> {
    return apiJson<NoteDto>(`${base}/notes/${id}`);
  },
  create(input: CreateNoteInput): Promise<NoteDto> {
    return apiJson<NoteDto>(`${base}/notes`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  update(id: string, input: UpdateNoteInput): Promise<NoteDto> {
    return apiJson<NoteDto>(`${base}/notes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  publish(id: string): Promise<NoteDto> {
    return apiJson<NoteDto>(`${base}/notes/${id}/publish`, { method: 'POST' });
  },
  remove(id: string): Promise<void> {
    return apiVoid(`${base}/notes/${id}`, { method: 'DELETE' });
  },
};
