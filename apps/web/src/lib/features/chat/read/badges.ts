import type { ChannelDto } from '@collab/shared';

/** Display cap from `docs/REALTIME_CHAT.md` §5; API counts stay real. */
export const UNREAD_BADGE_CAP = 99;

/** Total unread channel messages for sidebar/title/app badges. */
export function chatUnreadTotal(channels: ChannelDto[]): number {
  return channels.reduce((total, channel) => total + channel.unreadCount, 0);
}

function setAppBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  const badge = navigator as Navigator & {
    setAppBadge?: (value?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    const result =
      count > 0 ? badge.setAppBadge?.(Math.min(count, UNREAD_BADGE_CAP)) : badge.clearAppBadge?.();
    void result?.catch(() => undefined);
  } catch {
    // Badging is best-effort.
  }
}

/** Prefixes the document title; zero (or unmount) restores the plain title. */
export function applyChatTitleBadge(count: number): void {
  if (typeof document === 'undefined') return;
  const base = document.title.replace(/^\(\d+\+?\)\s*/, '');
  document.title = count > 0 ? `(${count > UNREAD_BADGE_CAP ? '99+' : count}) ${base}` : base;
}

/** App-level badge for total chat unread; survives route changes. */
export function setChatAppBadge(count: number): void {
  setAppBadge(count);
}
