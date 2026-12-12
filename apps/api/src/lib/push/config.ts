import type { Env } from '../../env';
import { base64UrlToBytes } from './encoding';

/** RFC 8292 VAPID signing material. All three values are required to send. */
export interface VapidConfig {
  subject: string;
  publicKey: string;
  privateKey: string;
}

function isPublicKey(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const bytes = base64UrlToBytes(value);
    return bytes.length === 65 && bytes[0] === 0x04;
  } catch {
    return false;
  }
}

function isPrivateKey(value: string | undefined): value is string {
  if (!value) return false;
  try {
    return base64UrlToBytes(value).length === 32;
  } catch {
    return false;
  }
}

/** The public key may be exposed before the rest of the configuration exists. */
export function readVapidPublicKey(env: Env): string | null {
  return isPublicKey(env.VAPID_PUBLIC_KEY) ? env.VAPID_PUBLIC_KEY : null;
}

/**
 * Reads and shape-checks VAPID configuration. Returns null when push is not
 * configured (development) or malformed, so callers can skip instead of
 * retrying forever. Never includes key material in errors.
 */
export function readVapidConfig(env: Env): VapidConfig | null {
  const subject = env.VAPID_SUBJECT;
  const validSubject =
    typeof subject === 'string' &&
    (subject.startsWith('mailto:') || subject.startsWith('https://'));
  if (!validSubject || !isPublicKey(env.VAPID_PUBLIC_KEY) || !isPrivateKey(env.VAPID_PRIVATE_KEY)) {
    return null;
  }
  return {
    subject,
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
  };
}
