<!--
  Sidebar: desktop shell navigation. 232px expanded, 56px icon rail collapsed.
  Collapsed rows reveal a tooltip on hover and keyboard focus.
-->
<script lang="ts">
  /* eslint-disable svelte/no-navigation-without-resolve -- project links and the new-project query are resolved before use */
  import { resolve } from '$app/paths';
  import { projects } from '$lib/features/projects/store.svelte';
  import { cx } from '$lib/utils/classes';
  import { sidebar } from './sidebar.svelte';
  import {
    Calendar,
    FolderKanban,
    House,
    Mail,
    MessageSquare,
    PanelLeftClose,
    PanelLeftOpen,
    Plus,
    SquareCheckBig,
    Users,
  } from 'lucide-svelte';

  export interface SidebarProps {
    collapsed: boolean;
    isAdmin: boolean;
    currentPath: string;
  }

  let { collapsed, isAdmin, currentPath }: SidebarProps = $props();

  const navigation = [
    { href: '/', match: '/', label: 'Home', icon: House },
    { href: '/chat', match: '/chat', label: 'Chat', icon: MessageSquare },
    { href: '/me', match: '/me', label: 'My work', icon: SquareCheckBig },
    { href: '/projects', match: '/projects', label: 'Projects', icon: FolderKanban },
    { href: '/calendar', match: '/calendar', label: 'Calendar', icon: Calendar },
  ] as const;

  const adminNavigation = [
    { href: '/admin/members', label: 'Members', icon: Users },
    { href: '/admin/invites', label: 'Invites', icon: Mail },
  ] as const;

  function isCurrent(match: string): boolean {
    return match === '/' ? currentPath === '/' : currentPath.startsWith(match);
  }
</script>

<aside
  class={cx(
    'hidden shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-150 lg:flex',
    collapsed ? 'w-14' : 'w-[232px]',
  )}
>
  <div class="flex h-12 shrink-0 items-center px-2">
    <a
      href={resolve('/')}
      aria-label="collab home"
      class={cx(
        'flex items-center gap-2 rounded-md text-base font-semibold text-text hover:bg-surface-hover',
        collapsed ? 'size-9 justify-center' : 'h-9 px-1.5',
      )}
    >
      <img src="/favicon.svg" alt="" width="24" height="24" class="size-6" />
      {#if !collapsed}collab{/if}
    </a>
  </div>

  <nav aria-label="Primary" class="flex flex-col gap-0.5 px-2 py-1">
    {#each navigation as item (item.href)}
      <a
        href={resolve(item.href)}
        aria-label={collapsed ? item.label : undefined}
        aria-current={isCurrent(item.match) ? 'page' : undefined}
        class={cx(
          'group relative flex h-9 items-center gap-3 rounded-md text-sm text-text-muted transition-colors',
          'hover:bg-surface-hover hover:text-text aria-[current=page]:bg-surface-active aria-[current=page]:text-text',
          'before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-transparent aria-[current=page]:before:bg-accent',
          collapsed ? 'justify-center px-0' : 'px-3',
        )}
      >
        <item.icon size={20} aria-hidden="true" class="shrink-0" />
        {#if collapsed}
          <span
            role="tooltip"
            class="pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-md bg-surface-active px-2 py-1 text-xs text-text shadow-md group-hover:block group-focus-within:block"
          >
            {item.label}
          </span>
        {:else}
          <span class="truncate">{item.label}</span>
        {/if}
      </a>
    {/each}
  </nav>

  {#if !collapsed}
    <div class="mt-2 min-h-0 flex-1 overflow-y-auto px-2">
      <div class="flex h-8 items-center justify-between pl-2">
        <p class="text-xs font-medium uppercase tracking-wide text-text-muted">Your projects</p>
        {#if isAdmin}
          <a
            href={`${resolve('/projects')}?new=1`}
            aria-label="New project"
            title="New project"
            class="grid size-6 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text coarse:size-10"
          >
            <Plus size={16} aria-hidden="true" />
          </a>
        {/if}
      </div>
      {#if projects.items.length === 0}
        <p class="px-2 py-1 text-xs text-text-muted">
          {projects.loading ? 'Loading…' : 'No projects yet'}
        </p>
      {:else}
        <ul class="list-none space-y-0.5 p-0">
          {#each projects.items.slice(0, 8) as project (project.id)}
            <li>
              <a
                href={resolve('/(app)/projects/[id]', { id: project.id })}
                aria-current={currentPath.startsWith(`/projects/${project.id}`)
                  ? 'page'
                  : undefined}
                class="flex h-8 items-center truncate rounded-md px-2 text-sm text-text-muted hover:bg-surface-hover hover:text-text aria-[current=page]:bg-surface-active aria-[current=page]:text-text"
              >
                <span class="truncate">{project.name}</span>
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {:else}
    <div class="flex-1"></div>
  {/if}

  <div class="shrink-0">
    {#if isAdmin}
      <nav aria-label="Admin" class="border-t border-line px-2 py-2">
        {#if !collapsed}
          <p class="px-2 py-1 text-xs font-medium uppercase tracking-wide text-text-muted">Admin</p>
        {/if}
        {#each adminNavigation as item (item.href)}
          <a
            href={resolve(item.href)}
            aria-label={collapsed ? item.label : undefined}
            aria-current={currentPath.startsWith(item.href) ? 'page' : undefined}
            class={cx(
              'group relative flex h-9 items-center gap-3 rounded-md text-sm text-text-muted hover:bg-surface-hover hover:text-text aria-[current=page]:bg-surface-active aria-[current=page]:text-text',
              collapsed ? 'justify-center px-0' : 'px-3',
            )}
          >
            <item.icon size={20} aria-hidden="true" class="shrink-0" />
            {#if collapsed}
              <span
                role="tooltip"
                class="pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-md bg-surface-active px-2 py-1 text-xs text-text shadow-md group-hover:block group-focus-within:block"
              >
                {item.label}
              </span>
            {:else}
              <span class="truncate">{item.label}</span>
            {/if}
          </a>
        {/each}
      </nav>
    {/if}

    <div class="border-t border-line p-2">
      <button
        type="button"
        onclick={() => sidebar.toggle()}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : undefined}
        class={cx(
          'group relative flex h-9 w-full items-center gap-3 rounded-md text-sm text-text-muted hover:bg-surface-hover hover:text-text',
          collapsed ? 'justify-center px-0' : 'px-3',
        )}
      >
        {#if collapsed}
          <PanelLeftOpen size={20} aria-hidden="true" />
          <span
            role="tooltip"
            class="pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-md bg-surface-active px-2 py-1 text-xs text-text shadow-md group-hover:block group-focus-within:block"
          >
            Expand sidebar
          </span>
        {:else}
          <PanelLeftClose size={20} aria-hidden="true" />
          <span>Collapse</span>
        {/if}
      </button>
    </div>
  </div>
</aside>
