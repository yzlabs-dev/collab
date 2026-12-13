import type { NotificationDto } from '@collab/shared';
import { describe, expect, it } from 'vitest';
import { base64UrlToBytes, bytesToBase64Url } from '../../src/lib/push/encoding';
import {
  buildPushPayload,
  buildTestPushPayload,
  truncatePushBody,
} from '../../src/lib/push/payload';
import { classifyPushResult } from '../../src/lib/push/types';

const notification: Pick<NotificationDto, 'id' | 'type' | 'title' | 'body' | 'url' | 'entityId'> = {
  id: '01J0000000000000000000000A',
  type: 'mention',
  title: 'You were mentioned',
  body: 'Hi there',
  url: '/chat/01J0000000000000000000000B?around=01J0000000000000000000000C',
  entityId: '01J0000000000000000000000C',
};

describe('buildPushPayload', () => {
  it('builds the v1 payload with a type/entity tag', () => {
    expect(buildPushPayload(notification)).toEqual({
      v: 1,
      id: notification.id,
      title: 'You were mentioned',
      body: 'Hi there',
      url: notification.url,
      tag: 'mention:01J0000000000000000000000C',
      type: 'mention',
    });
  });

  it('truncates the body to 120 characters without splitting surrogate pairs', () => {
    const long = 'a'.repeat(150);
    expect(truncatePushBody(long)).toHaveLength(120);
    expect(buildPushPayload({ ...notification, body: long }).body).toBe('a'.repeat(120));

    const emoji = '😀'.repeat(121);
    const promoted = buildPushPayload({ ...notification, body: emoji }).body;
    expect(Array.from(promoted)).toHaveLength(120);
    expect(promoted).toBe('😀'.repeat(120));
  });

  it('keeps a short body unchanged', () => {
    expect(buildPushPayload({ ...notification, body: 'short' }).body).toBe('short');
  });

  it('builds a test payload with the same shape', () => {
    expect(buildTestPushPayload('01J0000000000000000000000D')).toMatchObject({
      v: 1,
      id: '01J0000000000000000000000D',
      url: '/',
      type: 'test',
      // A test the user cannot see is indistinguishable from a broken setup.
      force: true,
    });
  });

  it('does not force real notifications past the focused-window rule', () => {
    expect(buildPushPayload(notification).force).toBeUndefined();
  });

  it('never contains subscription keys or the endpoint', () => {
    const serialized = JSON.stringify(buildPushPayload(notification));
    expect(serialized).not.toMatch(/endpoint|p256dh|auth/i);
  });
});

describe('classifyPushResult', () => {
  it.each([
    [201, 'success'],
    [200, 'success'],
    [404, 'disable'],
    [410, 'disable'],
    [429, 'retry'],
    [500, 'retry'],
    [503, 'retry'],
    [400, 'failure'],
    [403, 'failure'],
    [413, 'failure'],
  ] as const)('classifies %i as %s', (status, expected) => {
    expect(classifyPushResult(status)).toBe(expected);
  });
});

describe('base64url helpers', () => {
  it('round trips bytes without padding', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const encoded = bytesToBase64Url(bytes);
    expect(encoded).not.toContain('=');
    expect(base64UrlToBytes(encoded)).toEqual(bytes);
  });

  it('accepts padded input and rejects other characters', () => {
    expect(base64UrlToBytes('AQID')).toEqual(new Uint8Array([1, 2, 3]));
    expect(() => base64UrlToBytes('not base64url!')).toThrow();
  });
});
