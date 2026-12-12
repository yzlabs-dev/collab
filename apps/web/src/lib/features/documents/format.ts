import { PREVIEWABLE_DOCUMENT_MIME_TYPES } from '@collab/shared';

export type DocumentKind =
  | 'image'
  | 'pdf'
  | 'text'
  | 'spreadsheet'
  | 'presentation'
  | 'archive'
  | 'audio'
  | 'video'
  | 'file';

const KIND_LABELS: Record<DocumentKind, string> = {
  image: 'Image',
  pdf: 'PDF',
  text: 'Text',
  spreadsheet: 'Spreadsheet',
  presentation: 'Presentation',
  archive: 'Archive',
  audio: 'Audio',
  video: 'Video',
  file: 'File',
};

const SPREADSHEET_TYPES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/vnd.oasis.opendocument.spreadsheet',
  'text/csv',
];

const PRESENTATION_TYPES = [
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-powerpoint',
  'application/vnd.oasis.opendocument.presentation',
];

const ARCHIVE_TYPES = [
  'application/zip',
  'application/x-zip-compressed',
  'application/x-7z-compressed',
  'application/x-rar-compressed',
  'application/x-tar',
  'application/gzip',
];

/** Short type label shown beside the icon; never colour alone. */
export function documentKind(mimeType: string, name: string): DocumentKind {
  const type = mimeType.toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type === 'application/pdf') return 'pdf';
  if (SPREADSHEET_TYPES.includes(type)) return 'spreadsheet';
  if (PRESENTATION_TYPES.includes(type)) return 'presentation';
  if (ARCHIVE_TYPES.includes(type)) return 'archive';
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('text/') || type === 'application/json' || type.endsWith('+json')) {
    return 'text';
  }

  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  if (['csv', 'xls', 'xlsx', 'ods'].includes(extension)) return 'spreadsheet';
  if (['ppt', 'pptx', 'odp', 'key'].includes(extension)) return 'presentation';
  if (['zip', '7z', 'rar', 'tar', 'gz', 'bz2'].includes(extension)) return 'archive';
  if (['md', 'txt', 'rtf', 'log'].includes(extension)) return 'text';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'heic'].includes(extension)) return 'image';
  return 'file';
}

export function documentKindLabel(kind: DocumentKind): string {
  return KIND_LABELS[kind];
}

export function canPreview(mimeType: string): boolean {
  return PREVIEWABLE_DOCUMENT_MIME_TYPES.includes(mimeType.toLowerCase());
}

/** Human file size with one decimal for fractional units. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

/** Upload date, with time for today's files. */
export function formatDocumentDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    hour: sameDay ? 'numeric' : undefined,
    minute: sameDay ? '2-digit' : undefined,
  });
}
