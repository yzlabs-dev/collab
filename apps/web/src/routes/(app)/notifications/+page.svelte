<script lang="ts">
  /* eslint-disable svelte/no-navigation-without-resolve -- notification URLs are API-provided deep links */
  import { goto } from '$app/navigation';
  import type { NotificationDto } from '@collab/shared';
  import Button from '$lib/components/ui/Button.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { relativeTime } from '$lib/features/tasks/labels';
  import {
    isReminderNotification,
    notificationTypeLabel,
    reminderActionLabel,
  } from '$lib/features/notifications/labels';
  import { notifications, type NotificationFilter } from '$lib/stores/notifications.svelte';
  import { onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';

  let filter = $state<NotificationFilter>('all');
  let actionError = $state('');
  let status = $state('');
  let busyId = $state<string | null>(null);

  const groups = $derived.by(() => {
    const map = new SvelteMap<string, NotificationDto[]>();
    for (const item of notifications.items) {
      const key = new Date(item.createdAt).toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      });
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return [...map.entries()].map(([label, items]) => ({ label, items }));
  });

  async function markAllRead(): Promise<void> {
    actionError = '';
    status = '';
    try {
      await notifications.markAllRead();
      status = 'All notifications marked read.';
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : 'Could not mark notifications read.';
    }
  }

  onMount(() => {
    void notifications.setFilter(filter);
  });

  async function chooseFilter(next: NotificationFilter): Promise<void> {
    if (next === filter) return;
    filter = next;
    status = '';
    await notifications.setFilter(next);
  }

  async function openNotification(event: MouseEvent, notification: NotificationDto): Promise<void> {
    event.preventDefault();
    actionError = '';
    try {
      await notifications.markRead(notification.id);
    } catch (cause) {
      actionError =
        cause instanceof Error ? cause.message : 'Could not mark that notification read.';
    }
    await goto(notification.url);
  }

  async function markRead(notification: NotificationDto): Promise<void> {
    busyId = notification.id;
    actionError = '';
    status = '';
    try {
      await notifications.markRead(notification.id);
      status = 'Notification marked read.';
    } catch (cause) {
      actionError =
        cause instanceof Error ? cause.message : 'Could not mark that notification read.';
    } finally {
      busyId = null;
    }
  }

  async function acknowledge(notification: NotificationDto): Promise<void> {
    busyId = notification.id;
    actionError = '';
    status = '';
    try {
      await notifications.acknowledge(notification.id);
      status = notification.type === 'reminder.due' ? 'Reminder completed.' : 'Reminder dismissed.';
    } catch (cause) {
      actionError = cause instanceof Error ? cause.message : 'Could not acknowledge the reminder.';
    } finally {
      busyId = null;
    }
  }

  async function loadMore(): Promise<void> {
    actionError = '';
    await notifications.loadMore();
  }
</script>

<svelte:head>
  <title>Notifications · collab</title>
</svelte:head>

<div class="flex flex-wrap items-end justify-between gap-3">
  <div>
    <h1 class="text-2xl font-semibold">Notifications</h1>
    <p class="mt-1 text-sm text-text-muted">
      Mentions, assignments, calendar changes and reminders.
    </p>
  </div>
  <div class="flex flex-wrap items-center gap-2">
    <div role="group" aria-label="Filter notifications" class="flex rounded-md bg-surface p-0.5">
      <button
        type="button"
        aria-pressed={filter === 'all'}
        onclick={() => void chooseFilter('all')}
        class="h-8 rounded-sm px-3 text-sm text-text-muted aria-pressed:bg-surface-raised aria-pressed:text-text coarse:h-11"
      >
        All
      </button>
      <button
        type="button"
        aria-pressed={filter === 'unread'}
        onclick={() => void chooseFilter('unread')}
        class="h-8 rounded-sm px-3 text-sm text-text-muted aria-pressed:bg-surface-raised aria-pressed:text-text coarse:h-11"
      >
        Unread
      </button>
    </div>
    <Button
      variant="ghost"
      size="sm"
      disabled={notifications.unreadCount === 0}
      onclick={() => void markAllRead()}
    >
      Mark all read
    </Button>
  </div>
</div>

{#if status}
  <p role="status" aria-live="polite" class="mt-4 text-sm text-text-muted">{status}</p>
{/if}
{#if actionError}
  <p role="alert" class="mt-4 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
    {actionError}
  </p>
{/if}

<div class="mt-6">
  {#if notifications.loading && !notifications.loaded}
    <div role="status" aria-busy="true" aria-label="Loading notifications" class="space-y-2">
      <Skeleton class="h-20 w-full" />
      <Skeleton class="h-20 w-full" />
      <Skeleton class="h-20 w-full" />
    </div>
  {:else if notifications.error && notifications.items.length === 0}
    <div role="alert" class="space-y-3">
      <p class="text-sm text-danger">{notifications.error}</p>
      <Button variant="secondary" onclick={() => void notifications.reload()}>Try again</Button>
    </div>
  {:else if notifications.items.length === 0}
    <EmptyState
      title={filter === 'unread' ? 'Nothing unread' : 'No notifications yet'}
      description={filter === 'unread'
        ? 'New notifications will show the unread marker.'
        : 'Mentions, assignments and reminders will appear here.'}
    />
  {:else}
    {#if notifications.error}
      <p role="alert" class="mb-3 text-sm text-danger">{notifications.error}</p>
    {/if}
    <ul
      aria-label="Notifications"
      class="m-0 list-none divide-y divide-line overflow-hidden rounded-xl bg-surface p-0"
    >
      {#each groups as group (group.label)}
        <li class="bg-bg px-4 pb-1 pt-4 first:pt-2">
          <h2 class="text-xs font-medium tracking-wide text-text-muted uppercase">{group.label}</h2>
        </li>
        {#each group.items as notification (notification.id)}
          <li class="flex flex-wrap items-start gap-3 px-4 py-3 hover:bg-surface-hover">
            <span
              class="mt-1.5 size-2 shrink-0 rounded-full {notification.readAt === null
                ? 'bg-accent'
                : 'bg-transparent'}"
              aria-hidden="true"
            ></span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <a
                  href={notification.url}
                  class="text-sm font-medium text-text underline-offset-2 hover:text-accent-fg hover:underline"
                  onclick={(event) => void openNotification(event, notification)}
                >
                  {notification.title}
                </a>
                {#if notification.readAt === null}
                  <span class="sr-only">Unread</span>
                {:else}
                  <span class="text-xs text-text-subtle">Read</span>
                {/if}
                {#if notification.acknowledgedAt !== null}
                  <span class="text-xs text-success">Acknowledged</span>
                {/if}
              </div>
              <p class="mt-0.5 line-clamp-2 text-sm text-text-muted">{notification.body}</p>
              <p class="mt-1 text-xs text-text-muted">
                {notificationTypeLabel(notification.type)} ·
                {relativeTime(notification.createdAt)}
              </p>
            </div>
            <div class="flex shrink-0 flex-wrap items-center gap-1">
              {#if notification.readAt === null}
                <Button
                  variant="ghost"
                  size="sm"
                  loading={busyId === notification.id}
                  onclick={() => void markRead(notification)}
                >
                  Mark read
                </Button>
              {/if}
              {#if isReminderNotification(notification.type) && notification.acknowledgedAt === null}
                <Button
                  variant="secondary"
                  size="sm"
                  loading={busyId === notification.id}
                  onclick={() => void acknowledge(notification)}
                >
                  {reminderActionLabel(notification.type)}
                </Button>
              {/if}
            </div>
          </li>
        {/each}
      {/each}
    </ul>

    {#if notifications.nextCursor}
      <div class="mt-4">
        <Button
          variant="secondary"
          loading={notifications.loadingMore}
          onclick={() => void loadMore()}
        >
          Load more
        </Button>
      </div>
    {/if}
  {/if}
</div>
