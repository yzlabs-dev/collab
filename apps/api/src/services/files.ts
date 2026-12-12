import {
  AppError,
  createIdGenerator,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_ENVELOPE_BYTES,
  type FileDto,
} from '@collab/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import { documents, files, type FileRow } from '../db/schema';
import type { Env } from '../env';
import { canRead } from '../policy';
import { hasProjectAccess } from './folders';

const ids = createIdGenerator();
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export type FileActor = { id: string; role: 'admin' | 'member' };

/** Minimum prefix kept in memory before the content type can be checked. */
const SNIFF_BYTES = 512;
/** Largest scalar multipart field accepted (projectId, name, ...). */
const MAX_FIELD_BYTES = 8 * 1024;
/**
 * R2 multipart part size; R2 requires equal non-final parts of at least 5 MiB.
 *
 * `put(key, ReadableStream)` requires a known length, and a multipart part has
 * none until it is parsed, so the file goes up as fixed 5 MiB parts. Cloudflare
 * accepts up to 100 MB request bodies on Free/Pro zones (200 MB Business, 5 GB
 * Enterprise; verified against `workers/platform/limits` in 2026-12); the
 * 25 MB file cap plus 1 MiB envelope is well under every plan.
 */
const R2_PART_BYTES = 5 * 1024 * 1024;

/** MIME types that may be rendered inline on a preview endpoint. */
export const PREVIEW_SAFE_MIME_TYPES: Readonly<Record<string, true>> = {
  'image/png': true,
  'image/jpeg': true,
  'image/gif': true,
  'image/webp': true,
  'application/pdf': true,
};

/** Extensions that are never accepted, whatever the declared type. */
const DENIED_EXTENSIONS: Readonly<Record<string, true>> = {
  exe: true,
  dll: true,
  sys: true,
  com: true,
  scr: true,
  msi: true,
  msp: true,
  cpl: true,
  pif: true,
  bat: true,
  cmd: true,
  hta: true,
  jar: true,
  app: true,
  js: true,
  mjs: true,
  cjs: true,
  jsx: true,
  ts: true,
  tsx: true,
  html: true,
  htm: true,
  xhtml: true,
  shtml: true,
  svg: true,
  svgz: true,
  php: true,
  php3: true,
  php4: true,
  php5: true,
  phtml: true,
  asp: true,
  aspx: true,
  jsp: true,
  cgi: true,
  pl: true,
  py: true,
  rb: true,
  sh: true,
  bash: true,
  zsh: true,
  fish: true,
  ps1: true,
  psm1: true,
  psd1: true,
  vbs: true,
  vbe: true,
  wsf: true,
  wsh: true,
  wasm: true,
  apk: true,
  dmg: true,
  iso: true,
};

/** Detected types that are never accepted. */
const DENIED_MIME_TYPES: Readonly<Record<string, true>> = {
  'text/html': true,
  'application/xhtml+xml': true,
  'image/svg+xml': true,
  'application/javascript': true,
  'text/javascript': true,
  'application/x-javascript': true,
  'application/x-msdownload': true,
  'application/x-dosexec': true,
  'application/x-executable': true,
  'application/x-elf': true,
  'application/x-mach-binary': true,
  'application/x-sh': true,
  'application/x-script': true,
  'text/x-script': true,
  'application/x-httpd-php': true,
  'application/x-perl': true,
  'application/x-python': true,
};

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  txt: 'text/plain',
  text: 'text/plain',
  log: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  xml: 'application/xml',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  toml: 'application/toml',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  ico: 'image/x-icon',
  heic: 'image/heic',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  epub: 'application/epub+zip',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  bz2: 'application/x-bzip2',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
};

const ZIP_BASED_EXTENSIONS: Readonly<Record<string, true>> = {
  docx: true,
  xlsx: true,
  pptx: true,
  odt: true,
  ods: true,
  odp: true,
  epub: true,
};

function extensionOf(filename: string): string {
  const base = filename.slice(filename.lastIndexOf('/') + 1).slice(filename.lastIndexOf('\\') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  const extension = base.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]{1,10}$/.test(extension) ? extension : '';
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  if (bytes.length < start + length) return '';
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function hasBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

/** Best-effort magic-byte sniffing. Returns null when the prefix is inconclusive. */
function sniffMime(head: Uint8Array): string | null {
  if (hasBytes(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (hasBytes(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (ascii(head, 0, 4) === 'GIF8') return 'image/gif';
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') return 'image/webp';
  if (ascii(head, 0, 5) === '%PDF-') return 'application/pdf';
  if (
    hasBytes(head, [0x50, 0x4b, 0x03, 0x04]) ||
    hasBytes(head, [0x50, 0x4b, 0x05, 0x06]) ||
    hasBytes(head, [0x50, 0x4b, 0x07, 0x08])
  ) {
    return 'application/zip';
  }
  if (hasBytes(head, [0x4d, 0x5a])) return 'application/x-msdownload';
  if (hasBytes(head, [0x7f, 0x45, 0x4c, 0x46])) return 'application/x-elf';
  if (
    hasBytes(head, [0xca, 0xfe, 0xba, 0xbe]) ||
    hasBytes(head, [0xfe, 0xed, 0xfa, 0xce]) ||
    hasBytes(head, [0xfe, 0xed, 0xfa, 0xcf])
  ) {
    return 'application/x-executable';
  }

  // Text formats have no binary signature; inspect the decoded prefix.
  const text = decoder
    .decode(head.subarray(0, 1024))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();
  if (!text) return null;
  if (text.startsWith('#!')) return 'application/x-script';
  if (
    text.startsWith('<!doctype html') ||
    text.startsWith('<html') ||
    text.startsWith('<head') ||
    text.startsWith('<body') ||
    text.startsWith('<script') ||
    text.startsWith('<iframe')
  ) {
    return 'text/html';
  }
  if (text.startsWith('<svg') || (text.startsWith('<?xml') && text.includes('<svg'))) {
    return 'image/svg+xml';
  }
  return null;
}

function assertExtensionAllowed(filename: string): void {
  const extension = extensionOf(filename);
  if (DENIED_EXTENSIONS[extension]) {
    throw new AppError('unsupported_media_type', 'This file type is not allowed');
  }
}

/**
 * Server-detected MIME type from magic bytes plus the filename extension. The
 * stored type is never the client-declared one.
 */
export function detectMimeType(filename: string, head: Uint8Array): string {
  assertExtensionAllowed(filename);
  const extension = extensionOf(filename);
  const extensionMime = MIME_BY_EXTENSION[extension];
  if (extensionMime && DENIED_MIME_TYPES[extensionMime]) {
    throw new AppError('unsupported_media_type', 'This file type is not allowed');
  }
  const sniffed = sniffMime(head);
  if (sniffed && DENIED_MIME_TYPES[sniffed]) {
    throw new AppError('unsupported_media_type', 'This file type is not allowed');
  }
  if (sniffed === 'application/zip' && ZIP_BASED_EXTENSIONS[extension] && extensionMime) {
    return extensionMime;
  }
  return sniffed ?? extensionMime ?? 'application/octet-stream';
}

/** Strips path segments and control characters, then caps the length. */
export function sanitizeFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? '';
  let cleaned = '';
  for (const character of base) {
    const code = character.codePointAt(0) ?? 0;
    const control = code <= 0x1f || code === 0x7f;
    const bidi = (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
    if (!control && !bidi) cleaned += character;
  }
  let name = cleaned.replace(/\s+/g, ' ').trim();
  if (!name) name = 'file';
  const maxLength = 200;
  if (name.length > maxLength) {
    const dot = name.lastIndexOf('.');
    const extension = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : '';
    name = name.slice(0, maxLength - extension.length) + extension;
  }
  return name;
}

export function isPreviewSafe(mimeType: string): boolean {
  return PREVIEW_SAFE_MIME_TYPES[mimeType] === true;
}

function concatBytes(left: Uint8Array, right: Uint8Array): Uint8Array {
  if (left.length === 0) return right;
  const merged = new Uint8Array(left.length + right.length);
  merged.set(left);
  merged.set(right, left.length);
  return merged;
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array, from = 0): number {
  const first = needle[0];
  if (first === undefined) return -1;
  const last = haystack.length - needle.length;
  outer: for (let index = from; index <= last; index += 1) {
    if (haystack[index] !== first) continue;
    for (let offset = 1; offset < needle.length; offset += 1) {
      if (haystack[index + offset] !== needle[offset]) continue outer;
    }
    return index;
  }
  return -1;
}

interface PartSink {
  write(chunk: Uint8Array): Promise<void>;
  end(): Promise<void>;
}

function parseContentDisposition(value: string): { name?: string; filename?: string } {
  const result: { name?: string; filename?: string } = {};
  const parameter = /;\s*([\w*-]+)=(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g;
  for (const match of value.matchAll(parameter)) {
    const key = (match[1] ?? '').toLowerCase();
    const quoted = match[2];
    const bare = match[3];
    let parsed = quoted !== undefined ? quoted.replace(/\\(["\\])/g, '$1') : (bare ?? '').trim();
    if (key === 'filename*') {
      const encoded = /^[^']*'[^']*'(.*)$/.exec(parsed);
      if (encoded?.[1] !== undefined) {
        try {
          parsed = decodeURIComponent(encoded[1]);
        } catch {
          // Keep the raw value; sanitization still runs.
        }
      }
      result.filename = parsed;
    } else if (key === 'filename') {
      result.filename = parsed;
    } else if (key === 'name') {
      result.name = parsed;
    }
  }
  return result;
}

function parseHeaders(raw: string): Map<string, string> {
  const headers = new Map<string, string>();
  for (const line of raw.split('\r\n')) {
    const separator = line.indexOf(':');
    if (separator <= 0) continue;
    headers.set(line.slice(0, separator).trim().toLowerCase(), line.slice(separator + 1).trim());
  }
  return headers;
}

/**
 * Streaming multipart/form-data parser. Each part is delivered to `onPartStart`,
 * which returns the sink that receives the part's body bytes. Nothing but one
 * multipart part is buffered at a time.
 */
async function parseMultipart(
  body: ReadableStream<Uint8Array>,
  boundary: string,
  onPartStart: (headers: Map<string, string>) => PartSink,
): Promise<void> {
  const reader = body.getReader();
  const boundaryBytes = encoder.encode(`--${boundary}`);
  const delimiter = encoder.encode(`\r\n--${boundary}`);
  let buffer: Uint8Array = new Uint8Array(0);
  let state: 'start' | 'headers' | 'body' = 'start';
  let sink: PartSink | null = null;
  let finished = false;

  const advance = async (): Promise<void> => {
    for (;;) {
      if (state === 'start') {
        const at = indexOfBytes(buffer, boundaryBytes);
        if (at < 0) {
          // Keep only a possible partial boundary; discard the preamble.
          if (buffer.length > boundaryBytes.length) {
            buffer = buffer.slice(buffer.length - boundaryBytes.length);
          }
          return;
        }
        buffer = buffer.slice(at + boundaryBytes.length);
        if (buffer.length === 0) return;
        if (buffer[0] === 0x2d && buffer[1] === 0x2d) {
          finished = true;
          return;
        }
        const lineEnd = indexOfBytes(buffer, encoder.encode('\r\n'));
        if (lineEnd < 0) return;
        buffer = buffer.slice(lineEnd + 2);
        state = 'headers';
        continue;
      }

      if (state === 'headers') {
        const headerEnd = indexOfBytes(buffer, encoder.encode('\r\n\r\n'));
        if (headerEnd < 0) return;
        const headers = parseHeaders(decoder.decode(buffer.subarray(0, headerEnd)));
        buffer = buffer.slice(headerEnd + 4);
        sink = onPartStart(headers);
        state = 'body';
        continue;
      }

      // body
      const delimiterAt = indexOfBytes(buffer, delimiter);
      if (delimiterAt < 0) {
        const keep = delimiter.length + 4;
        if (buffer.length > keep) {
          const chunk = buffer.slice(0, buffer.length - keep);
          buffer = buffer.slice(buffer.length - keep);
          await sink?.write(chunk);
        }
        return;
      }
      if (delimiterAt > 0) {
        await sink?.write(buffer.slice(0, delimiterAt));
      }
      await sink?.end();
      sink = null;
      buffer = buffer.slice(delimiterAt + delimiter.length);
      if (buffer.length < 2) return;
      if (buffer[0] === 0x2d && buffer[1] === 0x2d) {
        finished = true;
        return;
      }
      if (buffer[0] === 0x0d && buffer[1] === 0x0a) {
        buffer = buffer.slice(2);
        state = 'headers';
        continue;
      }
      throw new AppError('bad_request', 'Malformed multipart body');
    }
  };

  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer = concatBytes(buffer, value);
      await advance();
    }
    if (!finished) {
      if (sink) throw new AppError('bad_request', 'Malformed multipart body');
      throw new AppError('validation_failed', 'Upload requires a file part', { field: 'file' });
    }
  } finally {
    reader.releaseLock();
  }
}

class FieldSink implements PartSink {
  private chunks: Uint8Array[] = [];
  private size = 0;
  constructor(
    private readonly field: string,
    private readonly fields: Map<string, string>,
  ) {}

  async write(chunk: Uint8Array): Promise<void> {
    this.size += chunk.length;
    if (this.size > MAX_FIELD_BYTES) {
      throw new AppError('validation_failed', 'Multipart field is too large', {
        field: this.field,
      });
    }
    this.chunks.push(chunk);
  }

  async end(): Promise<void> {
    let value = '';
    for (const chunk of this.chunks) value += decoder.decode(chunk, { stream: true });
    value += decoder.decode();
    this.fields.set(this.field, value);
  }
}

/**
 * Streams one file part into R2 using multipart uploads, so the whole file is
 * never buffered. Aborting the writer removes every uploaded part.
 */
class R2FileSink implements PartSink {
  private head: Uint8Array = new Uint8Array(0);
  private pending: Uint8Array = new Uint8Array(0);
  private parts: R2UploadedPart[] = [];
  private upload: R2MultipartUpload | null = null;
  private partNumber = 1;
  private completed = false;
  private aborted = false;
  private total = 0;
  private detectedType: string | null = null;

  constructor(
    private readonly bucket: R2Bucket,
    private readonly key: string,
    private readonly filename: string,
  ) {
    assertExtensionAllowed(filename);
  }

  get mimeType(): string {
    return this.detectedType ?? 'application/octet-stream';
  }

  get sizeBytes(): number {
    return this.total;
  }

  private validate(prefix: Uint8Array): void {
    this.detectedType = detectMimeType(this.filename, prefix);
  }

  private async uploadPart(data: Uint8Array): Promise<void> {
    if (!this.upload) this.upload = await this.bucket.createMultipartUpload(this.key);
    const uploaded = await this.upload.uploadPart(this.partNumber, data);
    this.partNumber += 1;
    this.parts.push(uploaded);
  }

  private async enqueue(data: Uint8Array): Promise<void> {
    this.pending = concatBytes(this.pending, data);
    while (this.pending.length >= R2_PART_BYTES) {
      const part = this.pending.slice(0, R2_PART_BYTES);
      this.pending = this.pending.slice(R2_PART_BYTES);
      await this.uploadPart(part);
    }
  }

  async write(chunk: Uint8Array): Promise<void> {
    this.total += chunk.length;
    if (this.total > MAX_UPLOAD_BYTES) {
      throw new AppError('payload_too_large');
    }
    if (this.detectedType === null) {
      this.head = concatBytes(this.head, chunk);
      if (this.head.length >= SNIFF_BYTES) {
        this.validate(this.head);
        const buffered = this.head;
        this.head = new Uint8Array(0);
        await this.enqueue(buffered);
      }
      return;
    }
    await this.enqueue(chunk);
  }

  async end(): Promise<void> {
    if (this.detectedType === null) {
      if (this.head.length === 0) {
        throw new AppError('validation_failed', 'Empty files are not accepted', {
          field: 'file',
        });
      }
      this.validate(this.head);
    }
    if (this.head.length > 0) {
      const buffered = this.head;
      this.head = new Uint8Array(0);
      await this.enqueue(buffered);
    }
    if (this.pending.length > 0) {
      const final = this.pending;
      this.pending = new Uint8Array(0);
      await this.uploadPart(final);
    }
    if (this.parts.length === 0) {
      throw new AppError('validation_failed', 'Empty files are not accepted', { field: 'file' });
    }
    const upload = this.upload;
    if (!upload) throw new AppError('internal');
    await upload.complete(this.parts);
    this.completed = true;
  }

  /** Removes a partial or completed upload. Idempotent. */
  async abort(): Promise<void> {
    if (this.aborted) return;
    this.aborted = true;
    if (this.upload && !this.completed) {
      try {
        await this.upload.abort();
      } catch {
        // The parts never became an object; nothing else to clean up.
      }
      return;
    }
    if (this.completed) {
      await deleteR2Object(this.bucket, this.key);
    }
  }
}

export async function deleteR2Object(bucket: R2Bucket, key: string): Promise<void> {
  try {
    await bucket.delete(key);
  } catch {
    // Best effort: the orphan cron retries unreferenced rows.
  }
}

export interface StoredUpload {
  id: string;
  r2Key: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  fields: Map<string, string>;
}

function parseBoundary(contentType: string): string {
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    throw new AppError('validation_failed', 'Expected multipart/form-data');
  }
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const boundary = (match?.[1] ?? match?.[2] ?? '').trim();
  if (!boundary || boundary.length > 70 || /[\r\n]/.test(boundary)) {
    throw new AppError('validation_failed', 'Invalid multipart boundary');
  }
  return boundary;
}

function r2KeyFor(id: string, now: number): string {
  const date = new Date(now);
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `files/${year}/${month}/${id}`;
}

const ALLOWED_FIELDS: Readonly<Record<string, true>> = {
  projectId: true,
  folderId: true,
  visibility: true,
  name: true,
};

/**
 * Reads `POST /files` and `POST /documents` multipart bodies. The file part is
 * streamed to R2; scalar fields are buffered (they are small). The returned
 * upload is not yet in D1: callers persist it, or the R2 object is deleted.
 */
export async function uploadMultipart(env: Env, request: Request): Promise<StoredUpload> {
  const boundary = parseBoundary(request.headers.get('content-type') ?? '');
  const declared = request.headers.get('content-length');
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isFinite(length) || length < 0) {
      throw new AppError('bad_request', 'Invalid Content-Length header');
    }
    if (length > MAX_UPLOAD_ENVELOPE_BYTES) {
      throw new AppError('payload_too_large');
    }
  }
  if (!request.body) {
    throw new AppError('validation_failed', 'Upload requires a file part', { field: 'file' });
  }

  const now = Date.now();
  const id = ids.ulid();
  const r2Key = r2KeyFor(id, now);
  const fields = new Map<string, string>();
  let fileSink: R2FileSink | null = null;
  let filename: string | null = null;

  try {
    await parseMultipart(request.body, boundary, (headers) => {
      const disposition = parseContentDisposition(headers.get('content-disposition') ?? '');
      if (disposition.filename !== undefined) {
        if (disposition.name !== 'file') {
          throw new AppError('validation_failed', 'The file part must be named "file"', {
            field: 'file',
          });
        }
        if (fileSink) {
          throw new AppError('validation_failed', 'Only one file part is allowed', {
            field: 'file',
          });
        }
        filename = sanitizeFilename(disposition.filename);
        fileSink = new R2FileSink(env.FILES, r2Key, filename);
        return fileSink;
      }
      const field = disposition.name ?? '';
      if (!ALLOWED_FIELDS[field]) {
        throw new AppError('validation_failed', 'Unexpected multipart field', { field });
      }
      return new FieldSink(field, fields);
    });

    if (!fileSink || !filename) {
      throw new AppError('validation_failed', 'Upload requires a file part', { field: 'file' });
    }
    const sink = fileSink as R2FileSink;
    return {
      id,
      r2Key,
      name: filename,
      mimeType: sink.mimeType,
      sizeBytes: sink.sizeBytes,
      fields,
    };
  } catch (error) {
    if (fileSink) await (fileSink as R2FileSink).abort();
    throw error;
  }
}

function toFileDto(row: FileRow): FileDto {
  return {
    id: row.id,
    name: row.name,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
  };
}

/** Persists an unattached upload for chat attachments (T048). */
export async function createUnattachedFile(
  env: Env,
  actor: FileActor,
  upload: StoredUpload,
): Promise<FileDto> {
  const db = createDb(env.DB);
  const row: FileRow = {
    id: upload.id,
    r2Key: upload.r2Key,
    name: upload.name,
    mimeType: upload.mimeType,
    sizeBytes: upload.sizeBytes,
    uploadedBy: actor.id,
    createdAt: Date.now(),
    deletedAt: null,
  };
  try {
    await db.insert(files).values(row).run();
  } catch (error) {
    await deleteR2Object(env.FILES, upload.r2Key);
    throw error;
  }
  return toFileDto(row);
}

async function attachmentGrantsAccess(
  db: Database,
  actor: FileActor,
  fileId: string,
): Promise<boolean> {
  // T048 adds attachments. Until then the table is absent and the branch is a
  // no-op; the query is written for the final schema.
  const tables = await db.get<{ count: number }>(
    sql`select count(*) as count from sqlite_master
        where type = 'table' and name in ('messages', 'message_attachments')`,
  );
  if ((tables?.count ?? 0) < 2) return false;
  const row = await db.get<{ ok: number }>(
    sql`select 1 as ok
        from message_attachments a
        join messages m on m.id = a.message_id
        join channel_members cm on cm.channel_id = m.channel_id
        where a.file_id = ${fileId} and m.deleted_at is null and cm.user_id = ${actor.id}
        limit 1`,
  );
  return Boolean(row);
}

/**
 * The single file-access predicate from `AUTH_AND_PERMISSIONS.md` §8: a
 * readable document grant, a live message-attachment grant, or - for files
 * that are not attached at all - the uploader.
 */
export async function canReadFile(env: Env, actor: FileActor, fileId: string): Promise<boolean> {
  const db = createDb(env.DB);
  const file = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), isNull(files.deletedAt)))
    .get();
  if (!file) return false;

  const document = await db
    .select()
    .from(documents)
    .where(and(eq(documents.fileId, fileId), isNull(documents.deletedAt)))
    .get();
  if (document) {
    const access = document.projectId
      ? await hasProjectAccess(db, actor, document.projectId)
      : false;
    if (
      canRead(
        actor,
        {
          kind: 'document',
          projectId: document.projectId,
          visibility: document.visibility,
          createdBy: document.createdBy,
          deletedAt: document.deletedAt,
        },
        access,
      )
    ) {
      return true;
    }
  }

  if (await attachmentGrantsAccess(db, actor, fileId)) return true;

  return file.uploadedBy === actor.id;
}

/**
 * Streams a stored file with the serving headers from
 * `AUTH_AND_PERMISSIONS.md` §8. The caller must already have authorized access.
 */
export async function streamFileResponse(
  env: Env,
  file: FileRow,
  preview: boolean,
): Promise<Response> {
  if (preview && !isPreviewSafe(file.mimeType)) {
    throw new AppError('unsupported_media_type', 'This file type cannot be previewed');
  }
  const object = await env.FILES.get(file.r2Key);
  if (!object || !object.body) throw new AppError('not_found');
  const headers = new Headers({
    'Content-Type': file.mimeType,
    'Content-Length': String(object.size),
    'Content-Disposition': preview ? 'inline' : 'attachment',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'",
    'Cache-Control': 'private, no-store',
  });
  return new Response(object.body, { status: 200, headers });
}

/** Authorized download/preview for `/files/:id/*`. */
export async function serveFile(
  env: Env,
  actor: FileActor,
  fileId: string,
  preview: boolean,
): Promise<Response> {
  if (!(await canReadFile(env, actor, fileId))) throw new AppError('not_found');
  const db = createDb(env.DB);
  const file = await db
    .select()
    .from(files)
    .where(and(eq(files.id, fileId), isNull(files.deletedAt)))
    .get();
  if (!file) throw new AppError('not_found');
  return streamFileResponse(env, file, preview);
}
