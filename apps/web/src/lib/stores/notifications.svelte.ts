import {
  isMutedProjectExempt,
  type NotificationDto,
  type NotificationPreferencesDto,
} from '@collab/shared';
import { notificationsApi } from '$lib/features/notifications/api';
import { ws, type WsClient } from '$lib/ws/client';
import { SvelteSet } from 'svelte/reactivity';

export type NotificationFilter = 'all' | 'unread';

const QUIET_TOASTS_KEY = 'collab.notifications.quietToasts';
const PAGE_LIMIT = 50;
const TOAST_MS = 8_000;

export function quietToastsEnabled(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(QUIET_TOASTS_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setQuietToasts(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(QUIET_TOASTS_KEY, String(enabled));
  } catch {
    // Storage can be unavailable; the setting applies to this session only.
  }
}

function setBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  const badge = navigator as Navigator & {
    setAppBadge?: (value?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    const result = count > 0 ? badge.setAppBadge?.(count) : badge.clearAppBadge?.();
    void result?.catch(() => undefined);
  } catch {
    // Badging is best-effort; unsupported browsers simply ignore it.
  }
}

function isActiveWindow(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'visible';
}

/**
 * In-app notification centre shared by the bell, the full page and settings.
 * REST supplies the initial state; WS frames keep two tabs consistent without
 * polling. Counts are adjusted incrementally, with a debounced refetch when an
 * update concerns a row outside the loaded page.
 */
export class NotificationsStore {
  items = $state<NotificationDto[]>([]);
  unreadCount = $state(0);
  filter = $state<NotificationFilter>('all');
  nextCursor = $state<string | null>(null);
  loading = $state(false);
  loadingMore = $state(false);
  loaded = $state(false);
  error = $state('');
  toast = $state<NotificationDto | null>(null);

  #client: WsClient;
  #initialized = false;
  #loadToken = 0;
  #muted = new SvelteSet<string>();
  #preferencesLoaded = false;
  #toastTimer: ReturnType<typeof setTimeout> | null = null;
  #countTimer: ReturnType<typeof setTimeout> | null = null;
  #countRevision = 0;

  constructor(client: WsClient = ws) {
    this.#client = client;
    client.on('notification.created', ({ notification }) => this.receive(notification));
    client.on('notification.updated', ({ notificationId, readAt, acknowledgedAt }) => {
      this.applyUpdated(notificationId, { readAt, acknowledgedAt });
    });
  }

  /** Connects the shared socket and loads the initial page and badge count. */
  start(): void {
    if (typeof WebSocket !== 'undefined') {
      this.#client.connect();
    }
    void this.init();
  }

  async init(): Promise<void> {
    if (this.#initialized) return;
    this.#initialized = true;
    await Promise.all([this.reload(), this.refreshCount(), this.loadPreferences()]);
  }

  /** Switches the All/Unread filter and reloads the first page. */
  async setFilter(filter: NotificationFilter): Promise<void> {
    if (this.filter === filter && this.loaded) return;
    this.filter = filter;
    await this.reload();
  }

  async reload(): Promise<void> {
    const token = ++this.#loadToken;
    this.loading = true;
    this.error = '';
    try {
      const page = await notificationsApi.list({
        unread: this.filter === 'unread',
        limit: PAGE_LIMIT,
      });
      if (token !== this.#loadToken) return;
      this.items = page.items;
      this.nextCursor = page.nextCursor;
      this.loaded = true;
    } catch (cause) {
      if (token === this.#loadToken) {
        this.error = cause instanceof Error ? cause.message : 'Could not load notifications.';
      }
    } finally {
      if (token === this.#loadToken) this.loading = false;
    }
  }

  async loadMore(): Promise<void> {
    if (!this.nextCursor || this.loadingMore) return;
    const filter = this.filter;
    this.loadingMore = true;
    this.error = '';
    try {
      const page = await notificationsApi.list({
        unread: filter === 'unread',
        cursor: this.nextCursor,
        limit: PAGE_LIMIT,
      });
      if (filter !== this.filter) return;
      const known = new SvelteSet(this.items.map((item) => item.id));
      this.items = [...this.items, ...page.items.filter((item) => !known.has(item.id))];
      this.nextCursor = page.nextCursor;
    } catch (cause) {
      this.error = cause instanceof Error ? cause.message : 'Could not load more notifications.';
    } finally {
      this.loadingMore = false;
    }
  }

  async refreshCount(): Promise<void> {
    const revision = this.#countRevision;
    try {
      const { count } = await notificationsApi.unreadCount();
      if (revision === this.#countRevision) this.applyCount(count);
    } catch {
      // The badge is non-critical; keep the last known value.
    }
  }

  /** Settings passes server preferences back so muted projects adjust the badge. */
  applyPreferences(preferences: NotificationPreferencesDto, refresh = true): void {
    this.#muted = new SvelteSet(preferences.mutedProjectIds);
    this.#preferencesLoaded = true;
    if (refresh) void this.refreshCount();
  }

  async markRead(id: string): Promise<void> {
    const item = this.items.find((entry) => entry.id === id);
    if (!item || item.readAt !== null) return;
    await notificationsApi.markRead(id);
    this.applyUpdated(id, { readAt: Date.now() });
  }

  async markAllRead(): Promise<void> {
    await notificationsApi.markAllRead();
    const now = Date.now();
    this.items =
      this.filter === 'unread'
        ? []
        : this.items.map((item) => (item.readAt === null ? { ...item, readAt: now } : item));
    this.#countRevision += 1;
    this.applyCount(0);
  }

  async acknowledge(id: string): Promise<NotificationDto> {
    const updated = await notificationsApi.acknowledge(id);
    this.applyDto(updated);
    return updated;
  }

  dismissToast(): void {
    if (this.#toastTimer !== null) {
      clearTimeout(this.#toastTimer);
      this.#toastTimer = null;
    }
    this.toast = null;
  }

  /** Test isolation: clears state without touching the shared socket. */
  reset(): void {
    this.#loadToken += 1;
    this.items = [];
    this.#countRevision += 1;
    this.applyCount(0);
    this.filter = 'all';
    this.nextCursor = null;
    this.loading = false;
    this.loadingMore = false;
    this.loaded = false;
    this.error = '';
    this.#initialized = false;
    this.#muted.clear();
    this.#preferencesLoaded = false;
    this.dismissToast();
    if (this.#countTimer !== null) {
      clearTimeout(this.#countTimer);
      this.#countTimer = null;
    }
  }

  private receive(notification: NotificationDto): void {
    if (this.items.some((item) => item.id === notification.id)) return;

    if (this.filter === 'all' || notification.readAt === null) {
      this.items = [notification, ...this.items];
    }

    if (notification.readAt !== null) return;

    if (this.#countsTowardsBadge(notification)) {
      this.#countRevision += 1;
      this.applyCount(this.unreadCount + 1);
      this.#announce(notification);
    }
    if (!this.#preferencesLoaded) this.#scheduleCountRefresh();
  }

  private applyUpdated(
    id: string,
    update: { readAt?: number | null; acknowledgedAt?: number | null },
  ): void {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) {
      this.#scheduleCountRefresh();
      return;
    }

    const previous = this.items[index]!;
    const next: NotificationDto = {
      ...previous,
      readAt: update.readAt !== undefined ? update.readAt : previous.readAt,
      acknowledgedAt:
        update.acknowledgedAt !== undefined ? update.acknowledgedAt : previous.acknowledgedAt,
    };

    if (previous.readAt === null && next.readAt !== null && this.#countsTowardsBadge(next)) {
      this.#countRevision += 1;
      this.applyCount(this.unreadCount - 1);
    }

    if (this.filter === 'unread' && next.readAt !== null) {
      this.items = this.items.filter((item) => item.id !== id);
    } else {
      const copy = [...this.items];
      copy[index] = next;
      this.items = copy;
    }
  }

  private applyDto(updated: NotificationDto): void {
    const index = this.items.findIndex((item) => item.id === updated.id);
    if (index === -1) {
      if (this.filter === 'all') this.items = [updated, ...this.items];
      return;
    }

    const previous = this.items[index]!;
    const becameRead = previous.readAt === null && updated.readAt !== null;
    if (becameRead && this.#countsTowardsBadge(updated)) {
      this.#countRevision += 1;
      this.applyCount(this.unreadCount - 1);
    }

    if (this.filter === 'unread' && updated.readAt !== null) {
      this.items = this.items.filter((item) => item.id !== updated.id);
    } else {
      const copy = [...this.items];
      copy[index] = updated;
      this.items = copy;
    }
  }

  #countsTowardsBadge(notification: NotificationDto): boolean {
    if (!notification.projectId || isMutedProjectExempt(notification.type)) return true;
    return !this.#muted.has(notification.projectId);
  }

  private applyCount(count: number): void {
    this.unreadCount = Math.max(0, Math.trunc(count));
    setBadge(this.unreadCount);
  }

  #announce(notification: NotificationDto): void {
    if (quietToastsEnabled() || !isActiveWindow()) return;
    this.dismissToast();
    this.toast = notification;
    this.#toastTimer = setTimeout(() => {
      this.#toastTimer = null;
      this.toast = null;
    }, TOAST_MS);
  }

  #scheduleCountRefresh(): void {
    if (this.#countTimer !== null) return;
    this.#countTimer = setTimeout(() => {
      this.#countTimer = null;
      void this.refreshCount();
    }, 100);
  }

  async loadPreferences(): Promise<void> {
    try {
      this.applyPreferences(await notificationsApi.preferences(), false);
    } catch {
      // Without muted projects the badge may briefly over-count; a mutation
      // or refresh corrects it.
    }
  }
}

export const notifications = new NotificationsStore();
