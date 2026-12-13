import {
  buildPushPayload,
  type PushMessage,
  type PushSubscription,
} from '@block65/webcrypto-web-push';
import type { Env } from '../../env';
import { recordPush } from '../../test-support/record';
import { readVapidConfig, type VapidConfig } from './config';
import type { PushGateway, PushSendResult, PushSubscriptionTarget } from './types';

/** Notifications older than a day are not worth waking a device for. */
export const PUSH_TTL_SECONDS = 24 * 60 * 60;

export type PushFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Pick<Response, 'status'>>;

/**
 * RFC 8291 aes128gcm + RFC 8292 VAPID sender. Encryption and JWT signing use
 * WebCrypto only; `@block65/webcrypto-web-push` is maintained for Workers and
 * pads every payload to 4096 bytes so its length does not leak.
 */
export class WebPushGateway implements PushGateway {
  constructor(
    private readonly vapid: VapidConfig,
    private readonly fetchImpl: PushFetch = fetch,
  ) {}

  async send(target: PushSubscriptionTarget, payload: string): Promise<PushSendResult> {
    const subscription: PushSubscription = {
      endpoint: target.endpoint,
      expirationTime: null,
      keys: { p256dh: target.p256dh, auth: target.auth },
    };
    const message: PushMessage = {
      // Sending a string keeps the already-serialized JSON payload byte-exact.
      data: payload,
      options: { ttl: PUSH_TTL_SECONDS, urgency: 'normal' },
    };
    const request = await buildPushPayload(message, subscription, this.vapid);
    // Call `fetch` as a bare function: Workers rejects a Web API invoked with a
    // foreign receiver ("Illegal invocation"), and `this.fetchImpl(...)` would
    // bind the gateway instance as `this`.
    const fetchImpl = this.fetchImpl;
    const response = await fetchImpl(target.endpoint, {
      method: 'POST',
      headers: request.headers,
      body: request.body,
    });
    return { status: response.status };
  }
}

/**
 * Development stand-in when VAPID keys are absent: accepts every send and
 * records it under `/__test/push` so local flows do not fail. Production and
 * tests without keys keep the "push not configured" behaviour.
 */
export class RecordingPushGateway implements PushGateway {
  constructor(private readonly env: Env) {}

  async send(target: PushSubscriptionTarget, payload: string): Promise<PushSendResult> {
    await recordPush(this.env, target.endpoint, payload);
    return { status: 201 };
  }
}

/** Creates the production gateway, or null when VAPID keys are absent. */
export function createPushGateway(env: Env, fetchImpl?: PushFetch): PushGateway | null {
  const vapid = readVapidConfig(env);
  if (vapid) {
    return new WebPushGateway(vapid, fetchImpl);
  }
  if (env.ENVIRONMENT === 'development') {
    return new RecordingPushGateway(env);
  }
  return null;
}

export interface FakePushCall {
  target: PushSubscriptionTarget;
  payload: string;
}

interface ScriptedResponse {
  status?: number;
  error?: Error;
}

/**
 * In-memory gateway for tests. Responses are scripted per endpoint; the
 * default for any unscripted send is `201`. It records the plaintext payload
 * so tests can assert on it without decrypting.
 */
export class FakePushGateway implements PushGateway {
  readonly calls: FakePushCall[] = [];
  private readonly scripted = new Map<string, ScriptedResponse[]>();

  /** Queues responses (or thrown errors) for one endpoint, in order. */
  respond(endpoint: string, ...responses: ScriptedResponse[]): this {
    const queue = this.scripted.get(endpoint) ?? [];
    queue.push(...responses);
    this.scripted.set(endpoint, queue);
    return this;
  }

  async send(target: PushSubscriptionTarget, payload: string): Promise<PushSendResult> {
    this.calls.push({ target, payload });
    const next = this.scripted.get(target.endpoint)?.shift();
    if (next?.error) {
      throw next.error;
    }
    return { status: next?.status ?? 201 };
  }
}
