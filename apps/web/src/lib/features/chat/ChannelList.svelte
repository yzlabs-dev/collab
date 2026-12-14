<!--
  ChannelList: grouped navigation for DMs, channels, project channels and side
  chats. Rows are 56px with a preview on mobile and compact on desktop; unread
  and mention badges stay live. The "Find…" field filters locally.
  Keyboard: native links/buttons, disclosures are buttons with aria-expanded.
-->
<script lang="ts">
  import type { ChannelDto } from '@collab/shared';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import DropdownMenu, { type MenuItem } from '$lib/components/ui/DropdownMenu.svelte';
  import IconButton from '$lib/components/ui/IconButton.svelte';
  import { projects } from '$lib/features/projects/store.svelte';
  import { relativeTime } from '$lib/features/tasks/labels';
  import { session } from '$lib/stores/session.svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { ChevronDown, ChevronRight, Ellipsis, Hash, Plus, Search, Settings } from 'lucide-svelte';
  import { channelDisplayName, unreadLabel } from './format';
  import PresenceDot from './presence/PresenceDot.svelte';

  export interface ChannelListProps {
    channels: ChannelDto[];
    viewerId: string;
    selectedId?: string;
    scope?: 'all' | 'project';
    projectId?: string;
    hrefFor: (channel: ChannelDto) => string;
    desktop?: boolean;
    onBrowse?: () => void;
    onNewChannel?: () => void;
    onNewDm?: () => void;
    onMarkRead?: (channel: ChannelDto) => void;
    onLeave?: (channel: ChannelDto) => void;
    onArchive?: (channel: ChannelDto) => void;
  }

  let {
    channels,
    viewerId,
    selectedId = '',
    scope = 'all',
    projectId,
    hrefFor,
    desktop = true,
    onBrowse,
    onNewChannel,
    onNewDm,
    onMarkRead,
    onLeave,
    onArchive,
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

  const COLLAPSED_KEY = 'chat.collapsedProjects';

  let showArchived = $state(false);
  let query = $state('');

  function readCollapsed(): string[] {
    try {
      const raw = localStorage.getItem(COLLAPSED_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string') : [];
    } catch {
      return [];
    }
  }

  const collapsedProjects = new SvelteSet<string>(readCollapsed());

  function toggleProject(id: string): void {
    if (collapsedProjects.has(id)) collapsedProjects.delete(id);
    else collapsedProjects.add(id);
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsedProjects]));
    } catch {
      // Collapse persistence is optional.
    }
  }

  const visible = $derived(
    channels.filter(
      (channel) =>
        (channel.archivedAt === null ||
          channel.id === selectedId ||
          (channel.kind === 'side' && showArchived)) &&
        (scope === 'all' || channel.projectId === projectId) &&
        (query.trim() === '' ||
          channelDisplayName(channel, viewerId).toLowerCase().includes(query.trim().toLowerCase())),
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

  function rowMenu(channel: ChannelDto): MenuItem[] {
    const items: MenuItem[] = [];
    if (onMarkRead && channel.lastMessageId && channel.unreadCount > 0) {
      items.push({ label: 'Mark read', onSelect: () => onMarkRead(channel) });
    }
    if (onLeave && channel.kind === 'workspace' && channel.name !== 'general') {
      items.push({ label: 'Leave channel', onSelect: () => onLeave(channel) });
    }
    if (onArchive && channel.kind === 'side') {
      items.push({
        label: channel.archivedAt === null ? 'Archive' : 'Unarchive',
        onSelect: () => onArchive(channel),
      });
    }
    return items;
  }

  function onNavKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const current = (event.target as HTMLElement).closest('[data-channel-link]');
    if (!current) return;
    const links = [
      ...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-channel-link]'),
    ];
    const index = links.indexOf(current as HTMLElement);
    if (index === -1) return;
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    links[(index + delta + links.length) % links.length]?.focus();
    event.preventDefault();
  }

  function otherMember(channel: ChannelDto): { name: string; avatarUrl: string | null } {
    const member =
      channel.members.find((candidate) => candidate.userId !== viewerId) ?? channel.members[0];
    return { name: member?.name ?? 'Unknown', avatarUrl: member?.avatarUrl ?? null };
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<nav
  aria-label="Channels"
  class="flex h-full min-h-0 flex-col bg-surface lg:border-r lg:border-line"
  onkeydown={onNavKeydown}
>
  <div class="hidden shrink-0 items-center justify-between gap-2 px-3 pt-2 lg:flex">
    <h2 class="text-sm font-semibold text-text">Chat</h2>
    {#if onBrowse}
      <IconButton label="Browse channels" onclick={onBrowse}>
        <Plus size={18} aria-hidden="true" />
      </IconButton>
    {/if}
  </div>

  <div class="relative shrink-0 px-2 py-2">
    <Search
      size={16}
      aria-hidden="true"
      class="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-text-muted"
    />
    <label class="sr-only" for="chat-find">Find conversations</label>
    <input
      id="chat-find"
      type="search"
      bind:value={query}
      placeholder="Find…"
      autocomplete="off"
      class="h-9 w-full rounded-md border border-border bg-surface-raised pl-9 pr-3 text-sm text-text placeholder:text-text-subtle focus-visible:border-border-strong coarse:h-11"
    />
  </div>

  <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 pb-2">
    <section aria-labelledby="dm-heading">
      <div class="flex h-8 items-center justify-between pl-2">
        <h2 id="dm-heading" class="text-xs font-medium uppercase tracking-wide text-text-muted">
          Direct messages
        </h2>
        {#if onNewDm}
          <IconButton label="New DM" class="size-6 coarse:size-10" onclick={onNewDm}>
            <Plus size={16} aria-hidden="true" />
          </IconButton>
        {/if}
      </div>
      {#if directMessages.length === 0}
        <p class="px-2 py-1 text-sm text-text-muted">No direct messages yet.</p>
      {:else}
        <ul class="mt-1 list-none space-y-0.5 p-0">
          {#each directMessages as channel (channel.id)}
            {@render channelRow(channel)}
          {/each}
        </ul>
      {/if}
    </section>

    <section aria-labelledby="workspace-heading">
      <div class="flex h-8 items-center justify-between pl-2">
        <h2
          id="workspace-heading"
          class="text-xs font-medium uppercase tracking-wide text-text-muted"
        >
          Channels
        </h2>
        <div class="flex items-center gap-0.5">
          {#if onBrowse}
            <IconButton label="Browse channels" class="size-6 coarse:size-10" onclick={onBrowse}>
              <Search size={16} aria-hidden="true" />
            </IconButton>
          {/if}
          {#if onNewChannel}
            <IconButton label="New channel" class="size-6 coarse:size-10" onclick={onNewChannel}>
              <Plus size={16} aria-hidden="true" />
            </IconButton>
          {/if}
        </div>
      </div>
      {#if workspaceChannels.length === 0}
        <p class="px-2 py-1 text-sm text-text-muted">No workspace channels yet.</p>
      {:else}
        <ul class="mt-1 list-none space-y-0.5 p-0">
          {#each workspaceChannels as channel (channel.id)}
            {@render channelRow(channel)}
          {/each}
        </ul>
      {/if}
    </section>

    {#if scope === 'all' || projectId}
      <section aria-labelledby="projects-heading">
        <h2
          id="projects-heading"
          class="px-2 text-xs font-medium uppercase tracking-wide text-text-muted"
        >
          Projects
        </h2>
        {#if projectGroups.length === 0}
          <p class="px-2 py-1 text-sm text-text-muted">No project channels yet.</p>
        {:else}
          <div class="mt-1 space-y-1">
            {#each projectGroups as group (group.id)}
              <div>
                <button
                  type="button"
                  aria-expanded={!collapsedProjects.has(group.id)}
                  onclick={() => toggleProject(group.id)}
                  class="flex h-8 w-full items-center gap-1 rounded-md px-2 text-sm font-medium text-text-muted hover:bg-surface-hover hover:text-text"
                >
                  {#if collapsedProjects.has(group.id)}
                    <ChevronRight size={14} aria-hidden="true" />
                  {:else}
                    <ChevronDown size={14} aria-hidden="true" />
                  {/if}
                  <span class="truncate">{group.name}</span>
                </button>
                {#if !collapsedProjects.has(group.id)}
                  <ul class="list-none space-y-0.5 p-0">
                    {#each group.channels as channel (channel.id)}
                      {@render channelRow(channel)}
                    {/each}
                  </ul>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    <section aria-labelledby="side-chats-heading">
      <div class="flex h-8 items-center justify-between pl-2">
        <h2
          id="side-chats-heading"
          class="text-xs font-medium uppercase tracking-wide text-text-muted"
        >
          Side chats
        </h2>
        {#if archivedSideChatCount > 0}
          <label class="flex items-center gap-1.5 pr-1 text-xs text-text-muted">
            <input type="checkbox" class="size-3.5 accent-accent" bind:checked={showArchived} />
            Show archived
          </label>
        {/if}
      </div>
      {#if sideChatGroups.length === 0}
        <p class="px-2 py-1 text-sm text-text-muted">No side chats yet.</p>
      {:else}
        <div class="mt-1 space-y-2">
          {#each sideChatGroups as group (group.id)}
            <div>
              <h3 class="truncate px-2 text-xs font-medium text-text-muted" title={group.label}>
                {group.label}
              </h3>
              <ul class="ml-2 list-none space-y-0.5 border-l border-line pl-1">
                {#each group.channels as channel (channel.id)}
                  {@render channelRow(channel)}
                {/each}
              </ul>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  </div>

  {#if session.user}
    <div class="shrink-0 border-t border-line p-2">
      <div class="flex items-center gap-2 rounded-md px-1 py-1">
        <span class="relative inline-flex">
          <Avatar name={session.user.name} src={session.user.avatarUrl} size={28} />
          <PresenceDot userId={session.user.id} class="absolute -right-0.5 -bottom-0.5" />
        </span>
        <span class="min-w-0 flex-1 truncate text-sm text-text">{session.user.name}</span>
        <a
          href="/settings/chat"
          aria-label="Chat settings"
          class="grid size-8 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text coarse:size-10"
        >
          <Settings size={16} aria-hidden="true" />
        </a>
      </div>
    </div>
  {/if}
</nav>

{#snippet channelRow(channel: ChannelDto)}
  {@const name = channelDisplayName(channel, viewerId)}
  {@const unread = channel.unreadCount > 0 || channel.mentionCount > 0}
  {@const menu = rowMenu(channel)}
  {@const direct = channel.kind === 'dm' || channel.kind === 'side'}
  {@const person = direct ? otherMember(channel) : null}
  <li class="group/row relative">
    <a
      href={hrefFor(channel)}
      data-channel-link
      aria-current={channel.id === selectedId ? 'page' : undefined}
      class="relative flex min-h-14 items-center gap-2 rounded-md py-1 pl-2 pr-8 text-sm text-text-muted hover:bg-surface-hover hover:text-text aria-[current=page]:bg-surface-active aria-[current=page]:text-text lg:min-h-8 lg:py-0 lg:pr-7"
    >
      {#if direct}
        <span class="relative inline-flex shrink-0">
          <Avatar name={person?.name ?? name} src={person?.avatarUrl} size={20} />
          <PresenceDot
            userId={channel.members.find((member) => member.userId !== viewerId)?.userId ?? ''}
            class="absolute -right-0.5 -bottom-0.5"
          />
        </span>
      {:else}
        <Hash size={16} aria-hidden="true" class="shrink-0 text-text-subtle" />
      {/if}

      <span class="min-w-0 flex-1">
        <span class="flex items-baseline justify-between gap-2">
          <span class:font-semibold={unread} class="truncate">{name}</span>
          {#if !desktop && channel.lastMessageAt}
            <span class="shrink-0 text-[11px] text-text-subtle">
              {relativeTime(channel.lastMessageAt)}
            </span>
          {/if}
        </span>
        {#if !desktop}
          <span class="block truncate text-xs text-text-muted">
            {channel.lastMessagePreview || 'No messages yet'}
          </span>
        {/if}
      </span>

      {#if channel.mentionCount > 0}
        <span class="sr-only">{badgeLabel(channel)}</span>
        <span
          aria-hidden="true"
          class="shrink-0 rounded-full bg-danger-solid px-1.5 py-0.5 text-xs font-semibold text-text-inverse"
        >
          {unreadLabel(channel.mentionCount)}
        </span>
      {:else if channel.unreadCount > 0}
        <span class="sr-only">{badgeLabel(channel)}</span>
        <span
          aria-hidden="true"
          class="shrink-0 rounded-full bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-text"
        >
          {unreadLabel(channel.unreadCount)}
        </span>
      {/if}
    </a>

    {#if menu.length > 0}
      <div
        class="absolute right-0.5 top-1/2 hidden -translate-y-1/2 max-lg:flex lg:group-hover/row:flex lg:group-focus-within/row:flex"
      >
        <DropdownMenu
          label={`${name} channel menu`}
          triggerLabel={`${name} channel menu`}
          items={menu}
          triggerClass="size-7 border-0 bg-transparent p-0 hover:bg-surface-active"
        >
          {#snippet trigger()}
            <Ellipsis size={16} aria-hidden="true" />
          {/snippet}
        </DropdownMenu>
      </div>
    {/if}
  </li>
{/snippet}
