import { Email } from '@collab/shared';

/**
 * Canonical email form (trimmed, lowercased, validated). Every writer must
 * store this form so `users.email` uniqueness is case-insensitive in practice.
 */
export function normalizeEmail(value: string): string {
  return Email.parse(value);
}
