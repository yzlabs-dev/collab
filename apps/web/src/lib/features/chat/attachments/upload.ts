import { AppErrorShape, type FileDto } from '@collab/shared';
import { ApiRequestError } from '$lib/api/json';

export interface UploadAttachmentOptions {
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
 * Uploads one unattached chat file (`POST /files`). XHR is used because fetch
 * cannot report upload progress and cannot abort cleanly in every browser.
 */
export function uploadChatFile(
  file: File,
  options: UploadAttachmentOptions = {},
): Promise<FileDto> {
  const { promise, resolve, reject } = Promise.withResolvers<FileDto>();

  if (options.signal?.aborted) {
    reject(new DOMException('Upload cancelled', 'AbortError'));
    return promise;
  }

  const form = new FormData();
  form.append('file', file, file.name);

  const xhr = new XMLHttpRequest();
  let settled = false;
  const onAbort = (): void => xhr.abort();
  const finish = (callback: () => void): void => {
    if (settled) return;
    settled = true;
    options.signal?.removeEventListener('abort', onAbort);
    callback();
  };

  xhr.open('POST', '/api/v1/files');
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
          resolve(JSON.parse(xhr.responseText) as FileDto);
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
  return promise;
}
