import type {
  ClientToServerFrame,
  ServerToClientFrame,
  ServerToClientFrameType,
} from '@collab/shared';
import { parseServerFrame } from '@collab/shared';
import { SELF } from 'cloudflare:test';

export const WS_TEST_URL = 'http://localhost:8787/api/v1/ws';
export const WS_TEST_ORIGIN = 'http://localhost:8787';

type FrameOf<T extends ServerToClientFrameType> = Extract<ServerToClientFrame, { t: T }>;

interface FrameWaiter {
  resolve: (frame: ServerToClientFrame) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  predicate: (frame: ServerToClientFrame) => boolean;
}

export interface ConnectWebSocketOptions {
  /** Session cookie, e.g. `session=<token>`. */
  cookie?: string;
  origin?: string;
  url?: string;
  /** Override the fetch used for the upgrade (defaults to the Worker `SELF`). */
  fetch?: (request: Request) => Promise<Response>;
}

/**
 * Minimal WebSocket client for API integration tests. Validates every inbound
 * frame with the shared protocol and buffers frames until a test awaits them.
 */
export class TestWebSocketClient {
  readonly ws: WebSocket;
  readonly received: ServerToClientFrame[] = [];

  private readonly queue: ServerToClientFrame[] = [];
  private readonly waiters: FrameWaiter[] = [];
  private closeInfo: { code: number; reason: string } | null = null;
  private readonly closeWaiters: {
    resolve: (info: { code: number; reason: string }) => void;
    timer: ReturnType<typeof setTimeout>;
  }[] = [];

  constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener('message', (event: MessageEvent) => this.onMessage(event.data));
    ws.addEventListener('close', (event: CloseEvent) => this.onClose(event.code, event.reason));
    ws.addEventListener('error', () => this.onClose(1006, 'connection error'));
    ws.accept();
  }

  /** Sends a protocol frame. */
  send(frame: ClientToServerFrame): void {
    this.ws.send(JSON.stringify(frame));
  }

  /** Sends raw text, for invalid/oversized frame tests. */
  sendRaw(payload: string | ArrayBuffer): void {
    this.ws.send(payload);
  }

  /** Waits for the next frame, in arrival order. */
  next(timeoutMs = 2000): Promise<ServerToClientFrame> {
    const queued = this.queue.shift();
    if (queued) {
      return Promise.resolve(queued);
    }
    if (this.closeInfo) {
      return Promise.reject(
        new Error(`Socket closed (${this.closeInfo.code}) before the next frame`),
      );
    }
    return this.waitForFrame(() => true, timeoutMs);
  }

  /** Waits until a frame of `type` (and optional predicate) arrives. */
  waitFor<T extends ServerToClientFrameType>(
    type: T,
    options: {
      timeoutMs?: number;
      predicate?: (frame: FrameOf<T>) => boolean;
    } = {},
  ): Promise<FrameOf<T>> {
    return this.waitForFrame(
      (frame) => frame.t === type && (options.predicate?.(frame as FrameOf<T>) ?? true),
      options.timeoutMs ?? 2000,
    ) as Promise<FrameOf<T>>;
  }

  /** Waits for the socket to close and returns its code and reason. */
  waitForClose(timeoutMs = 2000): Promise<{ code: number; reason: string }> {
    if (this.closeInfo) {
      return Promise.resolve(this.closeInfo);
    }
    // `Promise.withResolvers` is ES2024; the API targets ES2022/ES2023.
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Timed out waiting for the socket to close'));
      }, timeoutMs);
      this.closeWaiters.push({ resolve, timer });
    });
  }

  close(code = 1000, reason = 'test complete'): void {
    this.ws.close(code, reason);
  }

  private onMessage(data: unknown): void {
    const parsed = parseServerFrame(
      typeof data === 'string' ? data : (data as ArrayBuffer | ArrayBufferView),
    );
    if (!parsed.ok) {
      throw new Error(`Server sent an invalid frame: ${parsed.failure.message}`);
    }
    this.received.push(parsed.frame);
    for (let index = 0; index < this.waiters.length; index += 1) {
      const waiter = this.waiters[index];
      if (!waiter || !waiter.predicate(parsed.frame)) {
        continue;
      }
      this.waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(parsed.frame);
      return;
    }
    this.queue.push(parsed.frame);
  }

  private onClose(code: number, reason: string): void {
    if (this.closeInfo) {
      return;
    }
    this.closeInfo = { code, reason };
    for (const waiter of this.waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error(`Socket closed (${code}) while waiting for a frame`));
    }
    for (const waiter of this.closeWaiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.resolve(this.closeInfo);
    }
  }

  private waitForFrame(
    predicate: (frame: ServerToClientFrame) => boolean,
    timeoutMs: number,
  ): Promise<ServerToClientFrame> {
    for (let index = 0; index < this.queue.length; index += 1) {
      const frame = this.queue[index];
      if (frame && predicate(frame)) {
        this.queue.splice(index, 1);
        return Promise.resolve(frame);
      }
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.waiters.findIndex((waiter) => waiter.resolve === resolve);
        if (index >= 0) {
          this.waiters.splice(index, 1);
        }
        reject(new Error(`Timed out after ${timeoutMs} ms waiting for a frame`));
      }, timeoutMs);
      this.waiters.push({ resolve, reject, timer, predicate });
    });
  }
}

/** Opens an authenticated WebSocket upgrade and returns the test client. */
export async function connectWebSocket(
  options: ConnectWebSocketOptions = {},
): Promise<TestWebSocketClient> {
  const headers = new Headers({
    upgrade: 'websocket',
    origin: options.origin ?? WS_TEST_ORIGIN,
  });
  if (options.cookie) {
    headers.set('cookie', options.cookie);
  }
  const request = new Request(options.url ?? WS_TEST_URL, { headers });
  const response = options.fetch ? await options.fetch(request) : await SELF.fetch(request);
  if (response.status !== 101 || !response.webSocket) {
    const body = await response.text();
    throw new Error(`WebSocket upgrade failed with ${response.status}${body ? `: ${body}` : ''}`);
  }
  return new TestWebSocketClient(response.webSocket);
}
