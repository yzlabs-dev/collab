import { Role } from '@collab/shared';

/**
 * Headers the Worker adds when forwarding a WebSocket upgrade to `UserDO`.
 * They are set (never read from the client) by `GET /ws`; a DO request without
 * them is rejected. Loopback requests to a DO cannot be made from the internet.
 */
export const TRUSTED_USER_ID_HEADER = 'x-user-id';
export const TRUSTED_SESSION_ID_HEADER = 'x-session-id';
export const TRUSTED_USER_ROLE_HEADER = 'x-user-role';
export const TRUSTED_DEVICE_LABEL_HEADER = 'x-device-label';

export interface TrustedRequest {
  userId: string;
  sessionId: string;
  role: 'admin' | 'member';
  deviceLabel: string;
}

/** Reads and validates the trusted identity headers, or returns null. */
export function readTrustedRequest(request: Request): TrustedRequest | null {
  const userId = request.headers.get(TRUSTED_USER_ID_HEADER)?.trim();
  const sessionId = request.headers.get(TRUSTED_SESSION_ID_HEADER)?.trim();
  const role = Role.safeParse(request.headers.get(TRUSTED_USER_ROLE_HEADER));
  if (!userId || !sessionId || !role.success) {
    return null;
  }
  return {
    userId,
    sessionId,
    role: role.data,
    deviceLabel: (request.headers.get(TRUSTED_DEVICE_LABEL_HEADER) ?? 'Unknown device').slice(
      0,
      100,
    ),
  };
}
