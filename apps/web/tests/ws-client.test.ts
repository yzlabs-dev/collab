import { WS_CLOSE_CODES } from '@collab/shared';
import { WsClient } from '$lib/ws/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class MockSocket {
  static instances: MockSocket[] = [];

  url: string;
  readyState = 0;
  sent: string[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockSocket.instances.push(this);
  }

  send(payload: string): void {
    this.sent.push(payload);
  }

  close(): void {
    this.readyState = 3;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.(new Event('open'));
  }

  message(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) } as MessageEvent);
  }

  serverClose(code: number, reason = ''): void {
    this.readyState = 3;
    this.onclose?.({ code, reason, wasClean: true } as CloseEvent);
  }
}

function client(): WsClient {
  return new WsClient({
    url: 'ws://test/api/v1/ws',
    WebSocketImpl: MockSocket as unknown as typeof WebSocket,
  });
}

function latest(): MockSocket {
  const socket = MockSocket.instances.at(-1);
  if (!socket) throw new Error('No socket');
  return socket;
}

function sentFrames(socket: MockSocket): Array<{ t: string; [key: string]: unknown }> {
  return socket.sent.map((payload) => JSON.parse(payload) as { t: string });
}

beforeEach(() => {
  vi.useFakeTimers();
  MockSocket.instances = [];
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('WsClient', () => {
  it('connects, validates frames and emits typed events', () => {
    const socketClient = client();
    const ready = vi.fn();
    const invalid = vi.fn();
    socketClient.on('ready', ready);
    socketClient.on('invalidFrame', invalid);

    socketClient.connect();
    expect(socketClient.state).toBe('connecting');
    latest().open();
    expect(socketClient.state).toBe('open');

    latest().message({
      t: 'ready',
      userId: 'u1',
      serverTime: 1,
      presence: [{ userId: 'u2', state: 'active' }],
    });
    expect(ready).toHaveBeenCalledWith(expect.objectContaining({ t: 'ready', userId: 'u1' }));

    latest().message({ t: 'unknown.type' });
    expect(invalid).toHaveBeenCalledOnce();
    socketClient.disconnect();
  });

  it('pings every 25 seconds', () => {
    const socketClient = client();
    socketClient.connect();
    latest().open();
    vi.advanceTimersByTime(25_000);
    expect(sentFrames(latest()).some((frame) => frame.t === 'ping')).toBe(true);
    socketClient.disconnect();
  });

  it('reconnects with exponential backoff after a close', () => {
    const socketClient = client();
    socketClient.connect();
    latest().open();
    latest().serverClose(WS_CLOSE_CODES.normal);
    expect(socketClient.state).toBe('reconnecting');

    vi.advanceTimersByTime(499);
    expect(MockSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(MockSocket.instances).toHaveLength(2);

    // A failed retry doubles the delay before the next attempt.
    latest().serverClose(WS_CLOSE_CODES.normal);
    vi.advanceTimersByTime(999);
    expect(MockSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(MockSocket.instances).toHaveLength(3);
    socketClient.disconnect();
  });

  it('goes to login state on 4001 and never retries', () => {
    const socketClient = client();
    const revoked = vi.fn();
    socketClient.on('sessionRevoked', revoked);
    socketClient.connect();
    latest().open();
    latest().serverClose(WS_CLOSE_CODES.sessionRevoked);
    expect(revoked).toHaveBeenCalledOnce();
    expect(socketClient.state).toBe('closed');
    vi.advanceTimersByTime(120_000);
    expect(MockSocket.instances).toHaveLength(1);
  });

  it('reconnects once on 4002 and then surfaces a protocol error', () => {
    const socketClient = client();
    const protocolError = vi.fn();
    socketClient.on('protocolError', protocolError);
    socketClient.connect();
    latest().open();
    latest().serverClose(WS_CLOSE_CODES.protocolViolation);
    vi.advanceTimersByTime(500);
    expect(MockSocket.instances).toHaveLength(2);
    latest().serverClose(WS_CLOSE_CODES.protocolViolation);
    expect(protocolError).toHaveBeenCalledOnce();
    expect(socketClient.state).toBe('closed');
  });

  it('queues message sends while connecting and bounds the queue', () => {
    const socketClient = client();
    socketClient.connect();
    const sendFrame = (index: number) => ({
      t: 'message.send' as const,
      id: `req-${index}`,
      channelId: 'c1',
      clientMsgId: `client-${index}`,
      body: `message ${index}`,
    });

    expect(socketClient.send(sendFrame(0))).toBe(true);
    expect(socketClient.send({ t: 'ping' })).toBe(false);

    latest().open();
    expect(sentFrames(latest()).filter((frame) => frame.t === 'message.send')).toHaveLength(1);

    latest().serverClose(WS_CLOSE_CODES.normal);
    for (let index = 0; index < 50; index += 1) {
      socketClient.send(sendFrame(index));
    }
    expect(socketClient.queued).toBe(50);
    expect(socketClient.send(sendFrame(50))).toBe(false);
    socketClient.disconnect();
  });

  it('resolves request acks and sends presence idle after inactivity', async () => {
    const socketClient = client();
    socketClient.connect();
    latest().open();

    const pending = socketClient.request({
      t: 'reaction.set',
      id: 'req-ack',
      messageId: 'm1',
      emoji: '👍',
      on: true,
    });
    latest().message({ t: 'ack', id: 'req-ack', ok: true });
    await expect(pending).resolves.toMatchObject({ t: 'ack', ok: true });

    vi.advanceTimersByTime(60_000);
    expect(
      sentFrames(latest()).some((frame) => frame.t === 'presence.set' && frame.state === 'idle'),
    ).toBe(true);
    socketClient.disconnect();
  });
});
