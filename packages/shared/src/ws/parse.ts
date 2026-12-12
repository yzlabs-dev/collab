import { z } from 'zod';
import { ClientToServerFrame, ServerToClientFrame, WS_MAX_FRAME_BYTES } from './protocol';

// Shared runs on Workers, Node and the browser; its tsconfig only loads the
// ES libs, so declare the two universal Web APIs we use.
declare const TextEncoder: { new (): { encode(input?: string): Uint8Array } };
declare const TextDecoder: { new (): { decode(input?: ArrayBufferView): string } };

/** Why a frame could not be accepted. */
export type FrameParseFailureReason = 'too_large' | 'invalid_json' | 'invalid_frame';

export interface FrameParseFailure {
  reason: FrameParseFailureReason;
  message: string;
  issues?: z.ZodIssue[];
}

export type FrameParseResult<T> =
  { ok: true; frame: T } | { ok: false; failure: FrameParseFailure };

/** Raw frame payloads as delivered by the WebSocket APIs. */
export type RawFrame = string | ArrayBuffer | ArrayBufferView;

function toBytes(data: RawFrame): Uint8Array {
  if (typeof data === 'string') {
    return new TextEncoder().encode(data);
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/**
 * Validates an inbound frame: enforces the 64 KB limit, parses JSON and then
 * the Zod schema. Callers close the socket with `4002` on any failure.
 */
export function parseFrame<T>(
  schema: z.ZodType<T>,
  data: RawFrame,
  maxBytes = WS_MAX_FRAME_BYTES,
): FrameParseResult<T> {
  const bytes = toBytes(data);
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      failure: { reason: 'too_large', message: `Frame exceeds ${maxBytes} bytes` },
    };
  }

  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { ok: false, failure: { reason: 'invalid_json', message: 'Frame is not valid JSON' } };
  }

  const result = schema.safeParse(value);
  if (!result.success) {
    return {
      ok: false,
      failure: {
        reason: 'invalid_frame',
        message: z.prettifyError(result.error),
        issues: result.error.issues,
      },
    };
  }

  return { ok: true, frame: result.data };
}

/** Parses a client → server frame with the shared protocol schema. */
export function parseClientFrame(data: RawFrame): FrameParseResult<ClientToServerFrame> {
  return parseFrame(ClientToServerFrame, data);
}

/** Parses a server → client frame with the shared protocol schema. */
export function parseServerFrame(data: RawFrame): FrameParseResult<ServerToClientFrame> {
  return parseFrame(ServerToClientFrame, data);
}
