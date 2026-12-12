import {
  WS_CLOSE_CODES,
  parseServerFrame,
  type AckFrame,
  type ClientToServerFrame,
  type ServerToClientFrame,
} from '@collab/shared';

/**
 * Singleton chat WebSocket (`docs/REALTIME_CHAT.md` §4, `docs/FRONTEND_DESIGN.md`
 * §8). One connection per tab: heartbeat, Zod-validated frames, backoff with
 * jitter, a bounded queue for sends that arrive while reconnecting, presence
 * based on focus and inactivity, and close-code handling.
 */
export type ConnectionState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

/** Per-frame events keep the discriminated union narrow for subscribers. */
type ServerFrameEvents = {
  [K in ServerToClientFrame['t']]: Extract<ServerToClientFrame, { t: K }>;
};

export type WsEvents = ServerFrameEvents & {
  state: { state: ConnectionState; attempt: number };
  frame: ServerToClientFrame;
  sessionRevoked: undefined;
  protocolError: { message: string };
  invalidFrame: { message: string };
  connectionError: { message: string };
  close: { code: number; reason: string; wasClean: boolean };
};

type Listener<T> = (payload: T) => void;
type AcksRequiredFrame = Extract<ClientToServerFrame, { id: string }>;

const PING_INTERVAL_MS = 25_000;
const BASE_RECONNECT_MS = 500;
const MAX_RECONNECT_MS = 30_000;
const MAX_OUTBOUND_QUEUE = 50;
const IDLE_AFTER_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;

export interface WsClientOptions {
  url?: string | (() => string);
  WebSocketImpl?: typeof WebSocket;
}

/** `wss://…/api/v1/ws` in production, `ws://` on a local dev origin. */
export function defaultWebSocketUrl(): string {
  if (typeof location === 'undefined') return '/api/v1/ws';
  const url = new URL('/api/v1/ws', location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

function reconnectDelay(attempt: number, random = Math.random): number {
  const base = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** attempt);
  // ±20% jitter keeps reconnect storms apart without dropping below 0.5 s.
  const jittered = base * (0.8 + random() * 0.4);
  return Math.max(BASE_RECONNECT_MS, Math.min(MAX_RECONNECT_MS, Math.round(jittered)));
}

export class WsClient {
  #options: WsClientOptions;
  #socket: WebSocket | null = null;
  #state: ConnectionState = 'idle';
  #attempt = 0;
  #protocolFailures = 0;
  #queue: ClientToServerFrame[] = [];
  #listeners = new Map<keyof WsEvents, Set<Listener<never>>>();
  #pendingAcks = new Map<
    string,
    {
      resolve: (ack: AckFrame) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  #pingTimer: ReturnType<typeof setInterval> | null = null;
  #reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  #idleTimer: ReturnType<typeof setTimeout> | null = null;
  #presence: 'active' | 'idle' = 'active';
  #presenceBound = false;
  #onlineBound = false;
  #intentionalClose = false;

  constructor(options: WsClientOptions = {}) {
    this.#options = options;
  }

  get state(): ConnectionState {
    return this.#state;
  }

  get connected(): boolean {
    return this.#state === 'open' && this.#socket?.readyState === 1;
  }

  get queued(): number {
    return this.#queue.length;
  }

  on<K extends keyof WsEvents>(event: K, listener: Listener<WsEvents[K]>): () => void {
    const listeners = this.#listeners.get(event) ?? new Set<Listener<never>>();
    listeners.add(listener as Listener<never>);
    this.#listeners.set(event, listeners);
    return () => {
      listeners.delete(listener as Listener<never>);
    };
  }

  #emit<K extends keyof WsEvents>(event: K, payload: WsEvents[K]): void {
    const listeners = this.#listeners.get(event);
    if (!listeners) return;
    for (const listener of [...listeners]) {
      (listener as Listener<WsEvents[K]>)(payload);
    }
  }

  #setState(next: ConnectionState): void {
    if (this.#state === next) return;
    this.#state = next;
    this.#emit('state', { state: next, attempt: this.#attempt });
  }

  /** Opens the connection if it is not already connecting or open. */
  connect(): void {
    this.#intentionalClose = false;
    this.#bindOnline();
    this.startPresenceTracking();
    if (this.#state === 'open' || this.#state === 'connecting' || this.#state === 'reconnecting') {
      return;
    }
    this.#setState('connecting');
    this.#openSocket();
  }

  /** Explicit teardown used when the session ends or in tests. */
  disconnect(): void {
    this.#intentionalClose = true;
    this.#clearTimers();
    this.stopPresenceTracking();
    this.#unbindOnline();
    this.#queue = [];
    this.#rejectPendingAcks('The chat connection was closed.');
    const socket = this.#socket;
    this.#socket = null;
    if (socket && socket.readyState <= 1) {
      try {
        socket.close(WS_CLOSE_CODES.normal, 'client disconnect');
      } catch {
        // Already closing.
      }
    }
    this.#setState('closed');
  }

  /**
   * Sends a frame. `message.send` frames are queued (up to 50) while the
   * socket is connecting; other frames are dropped rather than queued.
   */
  send(frame: ClientToServerFrame): boolean {
    if (this.connected && this.#socket) {
      return this.#sendRaw(JSON.stringify(frame));
    }

    if (frame.t !== 'message.send') return false;
    if (this.#state === 'closed') return false;
    if (this.#queue.length >= MAX_OUTBOUND_QUEUE) {
      this.#emit('connectionError', { message: 'The offline message queue is full.' });
      return false;
    }
    this.#queue.push(frame);
    if (this.#state === 'idle') this.connect();
    return true;
  }

  /** Sends a frame that expects an `ack`, resolving (or rejecting) with it. */
  request(frame: AcksRequiredFrame, timeoutMs = REQUEST_TIMEOUT_MS): Promise<AckFrame> {
    if (!this.send(frame)) {
      return Promise.reject(new Error('The chat connection is not available.'));
    }

    const { promise, resolve, reject } = Promise.withResolvers<AckFrame>();
    const timer = setTimeout(() => {
      this.#pendingAcks.delete(frame.id);
      reject(new Error('The server did not acknowledge the request.'));
    }, timeoutMs);
    this.#pendingAcks.set(frame.id, { resolve, reject, timer });
    return promise;
  }

  /** Presence is sent from focus/activity/idle detection, or manually here. */
  setPresence(state: 'active' | 'idle'): void {
    if (this.#presence === state) return;
    this.#presence = state;
    this.#sendRaw(JSON.stringify({ t: 'presence.set', state }));
  }

  /** Binds focus, visibility and inactivity listeners once. */
  startPresenceTracking(): void {
    if (this.#presenceBound || typeof window === 'undefined') return;
    this.#presenceBound = true;
    window.addEventListener('focus', this.#onActivity);
    window.addEventListener('blur', this.#onInactive);
    window.addEventListener('keydown', this.#onActivity, { passive: true });
    window.addEventListener('pointerdown', this.#onActivity, { passive: true });
    document.addEventListener('visibilitychange', this.#onVisibility);
    this.#scheduleIdle();
  }

  stopPresenceTracking(): void {
    if (!this.#presenceBound || typeof window === 'undefined') return;
    this.#presenceBound = false;
    window.removeEventListener('focus', this.#onActivity);
    window.removeEventListener('blur', this.#onInactive);
    window.removeEventListener('keydown', this.#onActivity);
    window.removeEventListener('pointerdown', this.#onActivity);
    document.removeEventListener('visibilitychange', this.#onVisibility);
    if (this.#idleTimer !== null) {
      clearTimeout(this.#idleTimer);
      this.#idleTimer = null;
    }
  }

  #onActivity = (): void => {
    if (document.visibilityState === 'hidden') return;
    this.setPresence('active');
    this.#scheduleIdle();
  };

  #onInactive = (): void => {
    this.setPresence('idle');
    if (this.#idleTimer !== null) {
      clearTimeout(this.#idleTimer);
      this.#idleTimer = null;
    }
  };

  #onVisibility = (): void => {
    if (document.visibilityState === 'hidden') this.#onInactive();
    else this.#onActivity();
  };

  #scheduleIdle(): void {
    if (this.#idleTimer !== null) {
      clearTimeout(this.#idleTimer);
      this.#idleTimer = null;
    }
    this.#idleTimer = setTimeout(() => {
      this.#idleTimer = null;
      this.setPresence('idle');
    }, IDLE_AFTER_MS);
  }

  #bindOnline(): void {
    if (this.#onlineBound || typeof window === 'undefined') return;
    this.#onlineBound = true;
    window.addEventListener('online', this.#onOnline);
  }

  #unbindOnline(): void {
    if (!this.#onlineBound || typeof window === 'undefined') return;
    this.#onlineBound = false;
    window.removeEventListener('online', this.#onOnline);
  }

  #onOnline = (): void => {
    if (this.#state === 'open') return;
    if (this.#reconnectTimer !== null) {
      clearTimeout(this.#reconnectTimer);
      this.#reconnectTimer = null;
    }
    this.#openSocket();
  };

  #url(): string {
    const url = this.#options.url;
    if (typeof url === 'function') return url();
    return url ?? defaultWebSocketUrl();
  }

  #openSocket(): void {
    if (this.#state === 'closed') return;
    const Impl = this.#options.WebSocketImpl ?? globalThis.WebSocket;
    if (!Impl) {
      this.#setState('reconnecting');
      this.#emit('connectionError', {
        message: 'WebSockets are not available in this browser.',
      });
      this.#scheduleReconnect();
      return;
    }

    this.#clearReconnectTimer();
    if (this.#state !== 'reconnecting') this.#setState('connecting');

    let socket: WebSocket;
    try {
      socket = new Impl(this.#url());
    } catch (cause) {
      this.#emit('connectionError', {
        message: cause instanceof Error ? cause.message : 'Could not open the chat connection.',
      });
      this.#scheduleReconnect();
      return;
    }

    this.#socket = socket;
    socket.onopen = () => this.#handleOpen();
    socket.onmessage = (event) => this.#handleMessage(event.data);
    socket.onclose = (event) => this.#handleClose(event.code, event.reason, event.wasClean);
    socket.onerror = () => {
      // `close` follows; this only surfaces a readable message.
      this.#emit('connectionError', { message: 'The chat connection failed.' });
    };
  }

  #handleOpen(): void {
    this.#attempt = 0;
    this.#protocolFailures = 0;
    this.#setState('open');
    this.#startPing();
    this.#sendRaw(JSON.stringify({ t: 'presence.set', state: this.#presence }));

    const queued = this.#queue;
    this.#queue = [];
    for (const frame of queued) {
      if (!this.#sendRaw(JSON.stringify(frame))) {
        this.#queue.push(frame);
      }
    }
  }

  #handleMessage(data: unknown): void {
    const parsed = parseServerFrame(data as string | ArrayBuffer | ArrayBufferView);
    if (!parsed.ok) {
      this.#emit('invalidFrame', { message: parsed.failure.message });
      return;
    }

    const frame = parsed.frame;
    this.#emit('frame', frame);
    // Narrow per-type event for stores; `frame` stays available for catch-alls.
    this.#emit(frame.t, frame as never);

    if (frame.t === 'ack') {
      const pending = this.#pendingAcks.get(frame.id);
      if (pending) {
        clearTimeout(pending.timer);
        this.#pendingAcks.delete(frame.id);
        pending.resolve(frame);
      }
    }
  }

  #handleClose(code: number, reason: string, wasClean: boolean): void {
    this.#stopPing();
    this.#socket = null;
    this.#emit('close', { code, reason, wasClean });
    this.#rejectPendingAcks('The chat connection closed before the server replied.');

    if (this.#intentionalClose) {
      this.#setState('closed');
      return;
    }

    if (code === WS_CLOSE_CODES.sessionRevoked) {
      this.#setState('closed');
      this.#emit('sessionRevoked', undefined);
      return;
    }

    if (code === WS_CLOSE_CODES.originRejected) {
      this.#setState('closed');
      this.#emit('protocolError', { message: 'The chat server rejected this origin.' });
      return;
    }

    if (code === WS_CLOSE_CODES.protocolViolation) {
      this.#protocolFailures += 1;
      if (this.#protocolFailures > 1) {
        this.#setState('closed');
        this.#emit('protocolError', {
          message: 'The chat connection kept being rejected. Reload the page to retry.',
        });
        return;
      }
    }

    this.#setState('reconnecting');
    this.#scheduleReconnect();
  }

  #scheduleReconnect(): void {
    if (this.#state === 'closed') return;
    this.#clearReconnectTimer();
    const delay = reconnectDelay(this.#attempt);
    this.#attempt += 1;
    this.#setState('reconnecting');
    this.#reconnectTimer = setTimeout(() => {
      this.#reconnectTimer = null;
      this.#openSocket();
    }, delay);
  }

  #sendRaw(payload: string): boolean {
    const socket = this.#socket;
    if (!socket || socket.readyState !== 1) return false;
    try {
      socket.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  #startPing(): void {
    this.#stopPing();
    this.#pingTimer = setInterval(() => {
      if (this.connected) this.#sendRaw(JSON.stringify({ t: 'ping' }));
    }, PING_INTERVAL_MS);
  }

  #stopPing(): void {
    if (this.#pingTimer !== null) {
      clearInterval(this.#pingTimer);
      this.#pingTimer = null;
    }
  }

  #clearReconnectTimer(): void {
    if (this.#reconnectTimer !== null) {
      clearTimeout(this.#reconnectTimer);
      this.#reconnectTimer = null;
    }
  }

  #clearTimers(): void {
    this.#stopPing();
    this.#clearReconnectTimer();
  }

  #rejectPendingAcks(message: string): void {
    for (const [, pending] of this.#pendingAcks) {
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
    }
    this.#pendingAcks.clear();
  }
}

/** One socket per tab. Stores subscribe to this instance. */
export const ws = new WsClient();
