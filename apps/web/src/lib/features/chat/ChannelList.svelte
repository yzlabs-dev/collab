<!--
  ChannelList: grouped navigation for DMs, workspace channels, project channels
  and side chats nested under their parent label. Unread and mention badges are
  capped at 99+ and come from GET /channels plus live `unread.updated` frames.
  Archived side chats stay hidden until "Show archived" is checked.
  Keyboard: links and buttons are native; Projects is a <details> disclosure.
-->
<script lang="ts">
  import type { ChannelDto } from '@collab/shared';
  import { projects } from '$lib/features/projects/store.svelte';
  import { channelDisplayName, unreadLabel } from './format';
  import { chatSettings } from './settings.svelte';

  export interface ChannelListProps {
    channels: ChannelDto[];
    viewerId: string;
    selectedId?: string;
    scope?: 'all' | 'project';
    projectId?: string;
    hrefFor: (channel: ChannelDto) => string;
    onBrowse?: () => void;
    onNewChannel?: () => void;
    onNewDm?: () => void;
  }

  let {
    channels,
    viewerId,
    selectedId = '',
    scope = 'all',
    projectId,
    hrefFor,
    onBrowse,
    onNewChannel,
    onNewDm,
  }: ChannelListProps = $props();

  interface ProjectGroup {
    id: string;
    name: string;
    channels: ChannelDto[];
  }

  interface SideChatGroup {
    id: string;
    label: string;
    channels: ChannelDto[];
  }

  let showArchived = $state(false);

  const visible = $derived(
    channels.filter(
      (channel) =>
        (channel.archivedAt === null ||
          channel.id === selectedId ||
          (channel.kind === 'side' && showArchived)) &&
        (scope === 'all' || channel.projectId === projectId),
    ),
  );

  const directMessages = $derived(
    visible
      .filter((channel) => channel.kind === 'dm')
      .toSorted((left, right) =>
        channelDisplayName(left, viewerId).localeCompare(channelDisplayName(right, viewerId)),
      ),
  );
  const workspaceChannels = $derived(
    visible
      .filter((channel) => channel.kind === 'workspace')
      .toSorted((left, right) =>
        channelDisplayName(left, viewerId).localeCompare(channelDisplayName(right, viewerId)),
      ),
  );
  const groupChannels = $derived(
    visible.filter((channel) => channel.kind === 'project' && channel.projectId !== null),
  );

  const sideChatGroups = $derived.by(() => {
    const groups: Record<string, SideChatGroup> = {};
    for (const channel of visible) {
      if (channel.kind !== 'side') continue;
      const parent = channel.parent;
      const id = parent
        ? `${parent.type}:${parent.id}`
        : `unknown:${channel.parentId ?? channel.id}`;
      const group = groups[id] ?? {
        id,
        label: parent?.title ?? 'Side chat',
        channels: [],
      };
      group.channels = [...group.channels, channel];
      groups[id] = group;
    }
    return Object.values(groups)
      .map((group): SideChatGroup => ({
        ...group,
        channels: group.channels.toSorted((left, right) =>
          channelDisplayName(left, viewerId).localeCompare(channelDisplayName(right, viewerId)),
        ),
      }))
      .toSorted((left, right) => left.label.localeCompare(right.label));
  });

  const archivedSideChatCount = $derived(
    channels.filter(
      (channel) =>
        channel.kind === 'side' &&
        channel.archivedAt !== null &&
        (scope === 'all' || channel.projectId === projectId),
    ).length,
  );

  const projectGroups = $derived.by(() => {
    const names: Record<string, string> = Object.fromEntries(
      projects.items.map((project) => [project.id, project.name]),
    );
    const groups: Record<string, ChannelDto[]> = {};
    for (const channel of groupChannels) {
      const id = channel.projectId!;
      groups[id] = [...(groups[id] ?? []), channel];
    }
    return Object.entries(groups)
      .map(([id, items]): ProjectGroup => ({
        id,
        name: names[id] ?? 'Project',
        channels: items.toSorted((left, right) =>
          channelDisplayName(left, viewerId).localeCompare(channelDisplayName(right, viewerId)),
        ),
      }))
      .toSorted((left, right) => left.name.localeCompare(right.name));
  });

  function badgeLabel(channel: ChannelDto): string {
    const parts: string[] = [];
    if (channel.unreadCount > 0) {
      parts.push(
        `${channel.unreadCount} unread ${channel.unreadCount === 1 ? 'message' : 'messages'}`,
      );
    }
    if (channel.mentionCount > 0) {
      parts.push(`${channel.mentionCount} ${channel.mentionCount === 1 ? 'mention' : 'mentions'}`);
    }
    return parts.join(', ');
  }

  function toggleAnnouncements(event: Event): void {
    chatSettings.setAnnounceMessages((event.currentTarget as HTMLInputElement).checked);
  }
</script>

<nav
  aria-label="Channels"
  class="flex h-full flex-col gap-3 rounded-lg border border-border bg-surface p-3"
>
  <div class="flex flex-wrap gap-2">
    <button
      type="button"
      onclick={onNewChannel}
      class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-3 text-sm font-medium text-text hover:bg-surface-raised"
    >
      New channel
    </button>
    <button
      type="button"
      onclick={onNewDm}
      class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-3 text-sm font-medium text-text hover:bg-surface-raised"
    >
      New DM
    </button>
    {#if onBrowse}
      <button
        type="button"
        onclick={onBrowse}
        class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-3 text-sm text-text-muted hover:bg-surface-raised hover:text-text"
      >
        Browse channels
      </button>
    {/if}
  </div>

  <div class="min-h-0 flex-1 space-y-4 overflow-y-auto">
    <section aria-labelledby="dm-heading">
      <h2
        id="dm-heading"
        class="px-1 text-xs font-semibold tracking-wide text-text-muted uppercase"
      >
        Direct messages
      </h2>
      {#if directMessages.length === 0}
        <p class="px-1 py-1 text-sm text-text-muted">No direct messages yet.</p>
      {:else}
        <ul class="mt-1 list-none space-y-0.5 p-0">
          {#each directMessages as channel (channel.id)}
            {@render channelLink(channel)}
          {/each}
        </ul>
      {/if}
    </section>

    <section aria-labelledby="workspace-heading">
      <h2
        id="workspace-heading"
        class="px-1 text-xs font-semibold tracking-wide text-text-muted uppercase"
      >
        Workspace channels
      </h2>
      {#if workspaceChannels.length === 0}
        <p class="px-1 py-1 text-sm text-text-muted">No workspace channels yet.</p>
      {:else}
        <ul class="mt-1 list-none space-y-0.5 p-0">
          {#each workspaceChannels as channel (channel.id)}
            {@render channelLink(channel)}
          {/each}
        </ul>
      {/if}
    </section>

    {#if scope === 'all' || projectId}
      <details open class="group">
        <summary
          class="flex min-h-9 cursor-pointer list-none items-center justify-between rounded-md px-1 text-xs font-semibold tracking-wide text-text-muted uppercase hover:text-text"
        >
          Projects
          <span aria-hidden="true" class="text-[0.65rem]">▾</span>
        </summary>
        {#if projectGroups.length === 0}
          <p class="px-1 py-1 text-sm text-text-muted">No project channels yet.</p>
        {:else}
          <div class="mt-1 space-y-2">
            {#each projectGroups as group (group.id)}
              <div>
                <h3 class="px-1 text-sm font-medium text-text">{group.name}</h3>
                <ul class="list-none space-y-0.5 p-0">
                  {#each group.channels as channel (channel.id)}
                    {@render channelLink(channel)}
                  {/each}
                </ul>
              </div>
            {/each}
          </div>
        {/if}
      </details>
    {/if}

    <section aria-labelledby="side-chats-heading">
      <div class="flex items-center justify-between gap-2 px-1">
        <h2
          id="side-chats-heading"
          class="text-xs font-semibold tracking-wide text-text-muted uppercase"
        >
          Side chats
        </h2>
        {#if archivedSideChatCount > 0}
          <label class="flex min-h-9 items-center gap-1.5 text-xs text-text-muted">
            <input type="checkbox" class="size-3.5 accent-accent" bind:checked={showArchived} />
            Show archived
          </label>
        {/if}
      </div>
      {#if sideChatGroups.length === 0}
        <p class="px-1 py-1 text-sm text-text-muted">No side chats yet.</p>
      {:else}
        <div class="mt-1 space-y-2">
          {#each sideChatGroups as group (group.id)}
            <div>
              <h3 class="truncate px-1 text-sm font-medium text-text" title={group.label}>
                {group.label}
              </h3>
              <ul class="ml-2 list-none space-y-0.5 border-l border-border pl-1">
                {#each group.channels as channel (channel.id)}
                  {@render channelLink(channel)}
                {/each}
              </ul>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  </div>

  <label
    class="flex items-start gap-2 border-t border-border pt-3 text-sm text-text-muted"
    title="Screen readers announce new messages in the open channel"
  >
    <input
      type="checkbox"
      class="mt-1 size-4 accent-accent"
      checked={chatSettings.announceMessages}
      onchange={toggleAnnouncements}
    />
    <span>Announce new messages</span>
  </label>
</nav>

{#snippet channelLink(channel: ChannelDto)}
  <li>
    <a
      href={hrefFor(channel)}
      aria-current={channel.id === selectedId ? 'page' : undefined}
      class="flex min-h-10 items-center gap-2 rounded-md px-2 text-sm text-text-muted hover:bg-surface-raised hover:text-text aria-[current=page]:bg-surface-raised aria-[current=page]:text-text"
    >
      <span class="min-w-0 flex-1 truncate">
        {channel.kind === 'dm' || channel.kind === 'side' ? '' : '#'}{channelDisplayName(
          channel,
          viewerId,
        )}
        {#if channel.archivedAt !== null}
          <span class="ml-1 text-xs text-warning">(archived)</span>
        {/if}
      </span>
      {#if channel.mentionCount > 0}
        <span class="sr-only">{badgeLabel(channel)}</span>
        <span
          aria-hidden="true"
          class="rounded-full bg-danger px-1.5 py-0.5 text-xs font-semibold text-text-inverse"
        >
          {unreadLabel(channel.mentionCount)}
        </span>
      {:else if channel.unreadCount > 0}
        <span class="sr-only">{badgeLabel(channel)}</span>
        <span
          aria-hidden="true"
          class="rounded-full bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-text"
        >
          {unreadLabel(channel.unreadCount)}
        </span>
      {/if}
    </a>
  </li>
{/snippet}
