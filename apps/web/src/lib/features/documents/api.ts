import { AppErrorShape, type Visibility } from '@collab/shared';
import type {
  CreateFolderInput,
  DocumentDto,
  DocumentListDto,
  FolderDto,
  UpdateDocumentInput,
  UpdateFolderInput,
  UserSummaryDto,
} from '@collab/shared';
import { ApiRequestError, apiJson, apiVoid } from '$lib/api/json';

const base = '/api/v1';

export interface DocumentListFilters {
  scope: 'personal' | 'project';
  projectId?: string;
  folderId?: string | null;
  q?: string;
  cursor?: string;
  limit?: number;
}

export interface UploadDocumentOptions {
  projectId?: string;
  folderId?: string | null;
  /** Omitted for personal documents, which the API always stores as private. */
  visibility?: Visibility;
  name?: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

function parseError(status: number, text: string): ApiRequestError {
  let body: unknown;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    body = null;
  }
  const parsed = AppErrorShape.safeParse(body);
  if (parsed.success) {
    return new ApiRequestError(
      status,
      parsed.data.error.code,
      parsed.data.error.message,
      parsed.data.error.details,
    );
  }
  return new ApiRequestError(
    status,
    status === 413 ? 'payload_too_large' : 'internal',
    status === 413 ? 'This file is larger than the 25 MB limit.' : 'Upload failed.',
  );
}

/**
 * Uploads one document with progress and real cancellation. `fetch` cannot
 * report upload progress in browsers, so this uses XMLHttpRequest and aborts
 * the request when the caller cancels.
 */
export function uploadDocument(
  file: File,
  options: UploadDocumentOptions = {},
): Promise<DocumentDto> {
  return new Promise<DocumentDto>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'));
      return;
    }

    const form = new FormData();
    form.append('file', file, file.name);
    if (options.projectId) form.append('projectId', options.projectId);
    if (options.folderId) form.append('folderId', options.folderId);
    if (options.visibility) form.append('visibility', options.visibility);
    if (options.name) form.append('name', options.name);

    const xhr = new XMLHttpRequest();
    let settled = false;
    const onAbort = (): void => xhr.abort();

    const finish = (callback: () => void): void => {
      if (settled) return;
      settled = true;
      options.signal?.removeEventListener('abort', onAbort);
      callback();
    };

    xhr.open('POST', `${base}/documents`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'collab');

    xhr.upload.onprogress = (event) => {
      if (!options.onProgress) return;
      const total = event.total || file.size;
      if (total <= 0) return;
      options.onProgress(Math.min(100, Math.round((event.loaded / total) * 100)));
    };

    xhr.onload = () => {
      finish(() => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as DocumentDto);
          } catch {
            reject(new ApiRequestError(xhr.status, 'internal', 'Upload failed.'));
          }
        } else {
          reject(parseError(xhr.status, xhr.responseText));
        }
      });
    };
    xhr.onerror = () => {
      finish(() => reject(new ApiRequestError(0, 'network', 'Could not reach the server.')));
    };
    xhr.onabort = () => {
      finish(() => reject(new DOMException('Upload cancelled', 'AbortError')));
    };

    options.signal?.addEventListener('abort', onAbort, { once: true });
    xhr.send(form);
  });
}

/** Folders and documents share one endpoint family (`API_SPEC.md` §9). */
export const documentsApi = {
  folders(projectId?: string): Promise<FolderDto[]> {
    const params = new URLSearchParams({ kind: 'document' });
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
  list(filters: DocumentListFilters): Promise<DocumentListDto> {
    const params = new URLSearchParams({ scope: filters.scope });
    if (filters.projectId) params.set('projectId', filters.projectId);
    if (filters.folderId) params.set('folderId', filters.folderId);
    if (filters.q) params.set('q', filters.q);
    if (filters.cursor) params.set('cursor', filters.cursor);
    if (filters.limit) params.set('limit', String(filters.limit));
    return apiJson<DocumentListDto>(`${base}/documents?${params.toString()}`);
  },
  get(id: string): Promise<DocumentDto> {
    return apiJson<DocumentDto>(`${base}/documents/${id}`);
  },
  upload(file: File, options: UploadDocumentOptions = {}): Promise<DocumentDto> {
    return uploadDocument(file, options);
  },
  update(id: string, input: UpdateDocumentInput): Promise<DocumentDto> {
    return apiJson<DocumentDto>(`${base}/documents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  publish(id: string): Promise<DocumentDto> {
    return apiJson<DocumentDto>(`${base}/documents/${id}/publish`, { method: 'POST' });
  },
  remove(id: string): Promise<void> {
    return apiVoid(`${base}/documents/${id}`, { method: 'DELETE' });
  },
  previewUrl(id: string): string {
    return `${base}/documents/${encodeURIComponent(id)}/preview`;
  },
  downloadUrl(id: string): string {
    return `${base}/documents/${encodeURIComponent(id)}/download`;
  },
  users(): Promise<UserSummaryDto[]> {
    return apiJson<UserSummaryDto[]>(`${base}/users`);
  },
};
