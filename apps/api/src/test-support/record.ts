import type { Env } from '../env';
import type { EmailMessage } from '../lib/email/types';

/** KV prefixes for the recorded side effects exposed by `/__test/*`. */
export const RECORDED_EMAIL_PREFIX = '__test:email:';
export const RECORDED_PUSH_PREFIX = '__test:push:';

const RECORD_TTL_SECONDS = 60 * 60;

export interface RecordedEmail {
  at: number;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface RecordedPush {
  at: number;
  endpoint: string;
  payload: string;
}

function recordKey(prefix: string, now: number): string {
  const sequence = crypto.randomUUID().slice(0, 8);
  return `${prefix}${String(now).padStart(14, '0')}:${sequence}`;
}

async function listRecords<T>(env: Env, prefix: string): Promise<T[]> {
  const listed = await env.KV.list({ prefix, limit: 200 });
  const rows = await Promise.all(listed.keys.map((key) => env.KV.get(key.name)));
  return rows
    .flatMap((value) => {
      if (!value) return [];
      try {
        return [JSON.parse(value) as T];
      } catch {
        return [];
      }
    })
    .sort((a, b) => (a as { at: number }).at - (b as { at: number }).at);
}

async function clearRecords(env: Env, prefix: string): Promise<number> {
  const listed = await env.KV.list({ prefix, limit: 1000 });
  await Promise.all(listed.keys.map((key) => env.KV.delete(key.name)));
  return listed.keys.length;
}

/** Records an outbound email so E2E can read invite links without a mail server. */
export async function recordEmail(
  env: Env,
  message: EmailMessage,
  now = Date.now(),
): Promise<void> {
  const record: RecordedEmail = {
    at: now,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  };
  await env.KV.put(recordKey(RECORDED_EMAIL_PREFIX, now), JSON.stringify(record), {
    expirationTtl: RECORD_TTL_SECONDS,
  });
}

/** Records a push attempt; the payload is the already-serialized Web Push body. */
export async function recordPush(
  env: Env,
  endpoint: string,
  payload: string,
  now = Date.now(),
): Promise<void> {
  const record: RecordedPush = { at: now, endpoint, payload };
  await env.KV.put(recordKey(RECORDED_PUSH_PREFIX, now), JSON.stringify(record), {
    expirationTtl: RECORD_TTL_SECONDS,
  });
}

export function readRecordedEmails(env: Env): Promise<RecordedEmail[]> {
  return listRecords<RecordedEmail>(env, RECORDED_EMAIL_PREFIX);
}

export function clearRecordedEmails(env: Env): Promise<number> {
  return clearRecords(env, RECORDED_EMAIL_PREFIX);
}

export function readRecordedPush(env: Env): Promise<RecordedPush[]> {
  return listRecords<RecordedPush>(env, RECORDED_PUSH_PREFIX);
}

export function clearRecordedPush(env: Env): Promise<number> {
  return clearRecords(env, RECORDED_PUSH_PREFIX);
}
