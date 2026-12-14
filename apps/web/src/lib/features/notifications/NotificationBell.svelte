<!--
  NotificationBell: top-bar bell with an unread text alternative and a menu of
  the latest ten notifications. Keyboard: Enter/Space opens, arrows move, Esc
  closes; every action is a menu item.
-->
<script lang="ts">
  /* eslint-disable svelte/no-navigation-without-resolve -- notification URLs are API-provided deep links */
  import { DropdownMenu as Menu } from 'bits-ui';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { Bell } from 'lucide-svelte';
  import { onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { relativeTime } from '$lib/features/tasks/labels';
  import { notificationTypeLabel } from './labels';
  import { notifications, type NotificationsStore } from '$lib/stores/notifications.svelte';
  import type { NotificationDto } from '@collab/shared';

  export interface NotificationBellProps {
    store?: NotificationsStore;
  }

  let { store = notifications }: NotificationBellProps = $props();

  let open = $state(false);
  let actionError = $state('');

  const latest = $derived(store.items.slice(0, 10));
  const groups = $derived.by(() => {
    const map = new SvelteMap<string, NotificationDto[]>();
    for (const item of latest) {
      const key = new Date(item.createdAt).toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return [...map.entries()].map(([label, items]) => ({ label, items }));
  });
  const triggerLabel = $derived(
    store.unreadCount > 0
      ? `${store.unreadCount} unread notification${store.unreadCount === 1 ? '' : 's'}`
      : 'Notifications',
  );
  const visibleCount = $derived(store.unreadCount > 99 ? '99+' : String(store.unreadCount));

  onMount(() => {
    store.start();
    return () => store.dismissToast();
  });

  async function markAllRead(): Promise<void> {
    actionError = '';
    try {
      await store.markAllRead();
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : 'Could not mark notifications read.';
    }
  }

  async function openNotification(notification: NotificationDto): Promise<void> {
    actionError = '';
    try {
      await store.markRead(notification.id);
    } catch {
      // Opening the deep link still matters; the row may be marked read later.
    }
    await goto(notification.url);
  }

  async function openToast(): Promise<void> {
    const notification = store.toast;
    if (!notification) return;
    store.dismissToast();
    await openNotification(notification);
  }
</script>

<Menu.Root bind:open>
  <Menu.Trigger
    aria-label={triggerLabel}
    class="relative grid size-8 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text coarse:size-10"
  >
    <Bell size={18} aria-hidden="true" />
    {#if store.unreadCount > 0}
      <span
        aria-hidden="true"
        class="absolute right-0 top-0 inline-flex min-w-4 items-center justify-center rounded-full bg-danger-solid px-1 text-[0.625rem] font-semibold leading-4 text-text-inverse"
      >
        {visibleCount}
      </span>
    {/if}
  </Menu.Trigger>
  <Menu.Portal>
    <Menu.Content
      class="z-50 w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface-raised p-2 shadow-md"
    >
      <div class="flex items-center justify-between gap-2 px-2 py-1">
        <p class="text-sm font-semibold text-text">Notifications</p>
        {#if store.unreadCount > 0}
          <span class="text-xs text-text-muted">{store.unreadCount} unread</span>
        {/if}
      </div>

      {#if actionError}
        <p role="alert" class="px-2 py-1 text-xs text-danger">{actionError}</p>
      {/if}

      {#if store.loading && !store.loaded}
        <p class="px-2 py-3 text-sm text-text-muted" aria-busy="true">Loading notifications…</p>
      {:else if latest.length === 0}
        <p class="px-2 py-3 text-sm text-text-muted">You have no notifications yet.</p>
      {:else}
        <div class="max-h-96 overflow-y-auto">
          {#each groups as group (group.label)}
            <p
              class="px-2 pb-1 pt-2 text-[0.6875rem] font-medium tracking-wide text-text-muted uppercase"
            >
              {group.label}
            </p>
            <ul class="m-0 list-none p-0">
              {#each group.items as notification (notification.id)}
                <li>
                  <Menu.Item
                    class="flex w-full cursor-pointer gap-2 rounded-sm px-2 py-2 text-left text-sm text-text data-[highlighted]:bg-surface"
                    onSelect={() => void openNotification(notification)}
                  >
                    <span
                      class="mt-1.5 size-1.5 shrink-0 rounded-full {notification.readAt === null
                        ? 'bg-accent'
                        : 'bg-transparent'}"
                      aria-hidden="true"
                    ></span>
                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span class="font-medium">{notification.title}</span>
                      <span class="line-clamp-2 text-xs text-text-muted">{notification.body}</span>
                      <span class="text-[0.6875rem] text-text-muted">
                        {notificationTypeLabel(notification.type)} ·
                        {relativeTime(notification.createdAt)}
                      </span>
                    </span>
                  </Menu.Item>
                </li>
              {/each}
            </ul>
          {/each}
        </div>
      {/if}
      <Menu.Separator class="my-1 h-px bg-border" />
      <Menu.Item
        disabled={store.unreadCount === 0}
        class="flex min-h-10 cursor-pointer items-center rounded-sm px-2 text-sm text-text data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-surface"
        onSelect={() => void markAllRead()}
      >
        Mark all read
      </Menu.Item>
      <Menu.Item
        class="flex min-h-10 cursor-pointer items-center rounded-sm px-2 text-sm text-accent-fg data-[highlighted]:bg-surface"
        onSelect={() => void goto(resolve('/notifications'))}
      >
        View all notifications
      </Menu.Item>
    </Menu.Content>
  </Menu.Portal>
</Menu.Root>

{#if store.toast}
  <div
    role="status"
    aria-live="polite"
    aria-atomic="true"
    class="fixed bottom-20 right-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-md border border-info bg-surface-raised p-3 shadow-md lg:bottom-4"
  >
    <p class="text-sm font-medium text-text">{store.toast.title}</p>
    <p class="mt-1 text-xs text-text-muted">{store.toast.body}</p>
    <div class="mt-2 flex items-center justify-between gap-2">
      <a
        href={store.toast.url}
        class="text-sm text-accent-fg underline-offset-2 hover:underline"
        onclick={(event) => {
          event.preventDefault();
          void openToast();
        }}
      >
        View notification
      </a>
      <button
        type="button"
        class="min-h-9 rounded-sm px-2 text-xs text-text-muted hover:bg-surface hover:text-text"
        onclick={() => store.dismissToast()}
      >
        Dismiss toast
      </button>
    </div>
  </div>
{/if}
