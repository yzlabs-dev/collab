import {
  PREVIEWABLE_DOCUMENT_MIME_TYPES,
  type DocumentDto,
  type FileDto,
  type MessageAttachmentDto,
} from '@collab/shared';

/** What the composer hands to `messages.send`. */
export interface SendAttachments {
  attachmentFileIds: string[];
  shareDocumentIds: string[];
  attachments: MessageAttachmentDto[];
}

export type UploadStatus = 'queued' | 'uploading' | 'done' | 'error' | 'cancelled';

export interface PendingUpload {
  id: string;
  file: File;
  status: UploadStatus;
  progress: number;
  error: string;
  uploaded: FileDto | null;
  /** Local object URL for an image preview before the upload finishes. */
  previewUrl: string;
}

function previewable(mimeType: string): boolean {
  return PREVIEWABLE_DOCUMENT_MIME_TYPES.includes(mimeType);
}

export function attachmentFromFile(file: FileDto): MessageAttachmentDto {
  return {
    fileId: file.id,
    name: file.name,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    previewable: previewable(file.mimeType),
  };
}

export function attachmentFromDocument(document: DocumentDto): MessageAttachmentDto {
  return {
    fileId: document.fileId,
    name: document.name,
    mimeType: document.mimeType,
    sizeBytes: document.sizeBytes,
    previewable: previewable(document.mimeType),
  };
}

export function isImageAttachment(attachment: MessageAttachmentDto): boolean {
  return attachment.previewable && attachment.mimeType.toLowerCase().startsWith('image/');
}

export function filePreviewUrl(fileId: string): string {
  return `/api/v1/files/${encodeURIComponent(fileId)}/preview`;
}

export function fileDownloadUrl(fileId: string): string {
  return `/api/v1/files/${encodeURIComponent(fileId)}/download`;
}
