import {
  BLOCKED_UPLOAD_EXTENSIONS,
  BLOCKED_UPLOAD_MIME_TYPES,
  MAX_UPLOAD_BYTES,
} from '@collab/shared';
import { formatBytes } from './format';

export interface RejectedFile {
  file: File;
  message: string;
}

export interface FileValidation {
  accepted: File[];
  rejected: RejectedFile[];
}

/** Friendly client-side reason to refuse a file, or null when it can be sent. */
export function validateUploadFile(file: File): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const type = file.type.toLowerCase();
  if (BLOCKED_UPLOAD_EXTENSIONS.includes(extension) || BLOCKED_UPLOAD_MIME_TYPES.includes(type)) {
    return `“${file.name}” is a blocked file type. Upload documents, images, PDFs or archives instead.`;
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return `“${file.name}” is ${formatBytes(file.size)}. The limit is 25 MB per file.`;
  }
  return null;
}

export function validateUploadFiles(files: Iterable<File>): FileValidation {
  const accepted: File[] = [];
  const rejected: RejectedFile[] = [];
  for (const file of files) {
    const message = validateUploadFile(file);
    if (message) rejected.push({ file, message });
    else accepted.push(file);
  }
  return { accepted, rejected };
}
