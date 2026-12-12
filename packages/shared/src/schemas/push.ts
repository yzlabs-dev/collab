import { z } from 'zod';
import { Ulid } from '../ids';
import { UnixMs } from './common';

/** Base64url without padding is what `PushSubscription.getKey()` returns. */
const Base64Url = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[A-Za-z0-9_-]+={0,2}$/, 'Invalid base64url value');

/**
 * `POST /push/subscriptions` body. The browser sends the endpoint and the
 * subscription’s encryption keys; the server never echoes them back.
 */
export const PushSubscriptionInput = z.object({
  endpoint: z
    .url()
    .max(2048)
    .refine((value) => {
      const authority = /^https:\/\/([^/?#]+)/.exec(value)?.[1];
      return typeof authority === 'string' && !authority.includes('@');
    }, 'Push endpoints must use HTTPS without credentials'),
  keys: z.object({
    p256dh: Base64Url,
    auth: Base64Url,
  }),
  userAgent: z.string().max(512).optional(),
});
export type PushSubscriptionInput = z.infer<typeof PushSubscriptionInput>;

/** Result of an upsert; the id is the only subscription detail returned. */
export const PushSubscriptionDto = z.object({ id: Ulid });
export type PushSubscriptionDto = z.infer<typeof PushSubscriptionDto>;

/**
 * One subscribed device for the settings list. Endpoints and encryption keys
 * are never echoed back; only display metadata, so a user can recognise and
 * remove their own devices.
 */
export const PushSubscriptionSummaryDto = z.object({
  id: Ulid,
  userAgent: z.string().nullable(),
  deviceLabel: z.string(),
  createdAt: UnixMs,
  current: z.boolean(),
});
export type PushSubscriptionSummaryDto = z.infer<typeof PushSubscriptionSummaryDto>;

/** `GET /push/vapid-public-key`. */
export const VapidPublicKeyDto = z.object({ publicKey: z.string().min(1) });
export type VapidPublicKeyDto = z.infer<typeof VapidPublicKeyDto>;

/** `POST /push/test`: number of devices the test notification reached. */
export const PushTestResultDto = z.object({ sent: z.number().int().nonnegative() });
export type PushTestResultDto = z.infer<typeof PushTestResultDto>;
