<script lang="ts">
  import '../app.css';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { initTheme } from '$lib/stores/theme.svelte';
  import {
    Bell,
    Calendar,
    FolderKanban,
    Home,
    MessageSquare,
    Search,
    Settings,
  } from 'lucide-svelte';
  import { onMount, type Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();

  const navigation = [
    { href: '/', label: 'Home', icon: Home },
    { href: '/chat', label: 'Chat', icon: MessageSquare },
    { href: '/projects', label: 'Projects', icon: FolderKanban },
    { href: '/calendar', label: 'Calendar', icon: Calendar },
    { href: '/settings', label: 'Settings', icon: Settings },
  ] as const;

  const titles: ReadonlyArray<readonly [string, string]> = [
    ['/projects', 'Projects'],
    ['/chat', 'Chat'],
    ['/calendar', 'Calendar'],
    ['/settings', 'Settings'],
    ['/', 'Home'],
  ];

  const currentPath = $derived(page.url.pathname);
  const title = $derived(
    titles.find(
      ([prefix]) => currentPath === prefix || currentPath.startsWith(`${prefix}/`),
    )?.[1] ?? 'Not found',
  );

  function isCurrent(href: string): boolean {
    return href === '/' ? currentPath === '/' : currentPath.startsWith(href);
  }

  $effect(() => {
    document.title = `${title} · collab`;
  });

  onMount(initTheme);
</script>

<a
  href="#main-content"
  class="sr-only rounded-md bg-accent px-4 py-2 text-accent-text focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
>
  Skip to content
</a>

<div class="grid min-h-dvh grid-cols-1 lg:grid-cols-[15rem_minmax(0,1fr)]">
  <aside class="hidden border-r border-border bg-surface lg:flex lg:flex-col">
    <a href={resolve('/')} class="flex h-14 items-center gap-2 px-4 text-lg font-semibold">
      <span
        class="grid size-7 place-items-center rounded-md bg-accent text-sm text-accent-text"
        aria-hidden="true"
      >
        c
      </span>
      collab
    </a>
    <nav aria-label="Primary" class="flex flex-col gap-1 p-2">
      {#each navigation as item (item.href)}
        <a
          href={resolve(item.href)}
          aria-current={isCurrent(item.href) ? 'page' : undefined}
          class="flex min-h-11 items-center gap-3 rounded-md px-3 text-sm text-text-muted hover:bg-surface-raised hover:text-text aria-[current=page]:bg-surface-raised aria-[current=page]:text-text"
        >
          <item.icon size={18} aria-hidden="true" />
          {item.label}
        </a>
      {/each}
    </nav>
  </aside>

  <div class="flex min-h-dvh flex-col pb-20 lg:pb-0">
    <header
      class="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-bg px-4"
    >
      <a href={resolve('/')} class="text-lg font-semibold lg:hidden">collab</a>

      <div class="relative ml-auto w-full max-w-48 sm:max-w-xs">
        <Search
          size={16}
          aria-hidden="true"
          class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
        />
        <input
          type="search"
          aria-label="Search"
          placeholder="Search"
          class="min-h-11 w-full rounded-md border border-border bg-surface pl-9 pr-3 text-sm text-text placeholder:text-text-muted"
        />
      </div>

      <button
        type="button"
        aria-label="Notifications"
        class="grid size-11 place-items-center rounded-md text-text-muted hover:bg-surface-raised hover:text-text"
      >
        <Bell size={18} aria-hidden="true" />
      </button>

      <button
        type="button"
        aria-label="Account menu"
        class="grid size-11 place-items-center rounded-full border border-border bg-surface-raised text-sm font-medium"
      >
        Y
      </button>
    </header>

    <main id="main-content" tabindex="-1" class="mx-auto w-full max-w-5xl flex-1 p-4 lg:p-6">
      {@render children()}
    </main>
  </div>

  <nav
    aria-label="Mobile"
    class="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-surface lg:hidden"
  >
    {#each navigation as item (item.href)}
      <a
        href={resolve(item.href)}
        aria-current={isCurrent(item.href) ? 'page' : undefined}
        class="flex min-h-14 flex-col items-center justify-center gap-1 text-xs text-text-muted aria-[current=page]:text-text"
      >
        <item.icon size={18} aria-hidden="true" />
        {item.label}
      </a>
    {/each}
  </nav>
</div>
