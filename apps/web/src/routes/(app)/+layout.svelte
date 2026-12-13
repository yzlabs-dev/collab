<script lang="ts">
  import type { MeUserDto } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import DropdownMenu from '$lib/components/ui/DropdownMenu.svelte';
  import NotificationBell from '$lib/features/notifications/NotificationBell.svelte';
  import { install } from '$lib/features/pwa/install.svelte';
  import { projects } from '$lib/features/projects/store.svelte';
  import SearchBox from '$lib/features/search/SearchBox.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { ws } from '$lib/ws/client';
  import {
    Calendar,
    FolderKanban,
    Home,
    Mail,
    MessageSquare,
    Settings,
    SquareCheckBig,
    Users,
  } from 'lucide-svelte';
  import type { Snippet } from 'svelte';

  let { data, children }: { data: { user: MeUserDto }; children: Snippet } = $props();

  const baseNavigation = [
    { href: '/', match: '/', label: 'Home', icon: Home },
    { href: '/me', match: '/me', label: 'My work', icon: SquareCheckBig },
    { href: '/chat', match: '/chat', label: 'Chat', icon: MessageSquare },
    { href: '/projects', match: '/projects', label: 'Projects', icon: FolderKanban },
    { href: '/calendar', match: '/calendar', label: 'Calendar', icon: Calendar },
    { href: '/settings', match: '/settings', label: 'Settings', icon: Settings },
  ] as const;

  const navigation = baseNavigation;

  const titles: ReadonlyArray<readonly [string, string]> = [
    ['/me', 'My work'],
    ['/projects', 'Projects'],
    ['/chat', 'Chat'],
    ['/calendar', 'Calendar'],
    ['/search', 'Search'],
    ['/settings', 'Settings'],
    ['/admin/members', 'Members'],
    ['/admin/invites', 'Invites'],
    ['/', 'Home'],
  ];

  let projectsRequested = false;

  // The server closes the socket with the revocation code when a session is
  // revoked or the user is disabled. Handle it on every app page, not only on
  // chat surfaces, so the browser cannot stay in a signed-in shell.
  $effect(() =>
    ws.on('sessionRevoked', () => {
      session.user = null;
      // A query string cannot be expressed through `resolve()`; the path is a
      // literal route id, so the rule has nothing to validate here.
      // eslint-disable-next-line svelte/no-navigation-without-resolve
      void goto(`/login?next=${encodeURIComponent(currentPath)}`);
    }),
  );

  const currentUser = $derived(session.user ?? data.user);
  const currentPath = $derived(page.url.pathname);
  const title = $derived(
    titles.find(
      ([prefix]) => currentPath === prefix || currentPath.startsWith(`${prefix}/`),
    )?.[1] ?? 'Not found',
  );

  const menuItems = $derived([
    ...(install.canPrompt && !install.installed
      ? [{ label: 'Install app', onSelect: () => void install.prompt() }]
      : []),
    { label: 'Settings', onSelect: () => void goto(resolve('/settings')) },
    { label: 'Sign out', onSelect: () => void signOut() },
  ]);

  async function signOut(): Promise<void> {
    await session.logout();
    await goto(resolve('/login'));
  }

  function isCurrent(href: string): boolean {
    return href === '/' ? currentPath === '/' : currentPath.startsWith(href);
  }

  $effect(() => {
    document.title = `${title} · collab`;
  });

  $effect(() => {
    if (session.user && !projectsRequested) {
      projectsRequested = true;
      void projects.load();
    }
  });
</script>

<div class="grid min-h-dvh grid-cols-1 lg:grid-cols-[15rem_minmax(0,1fr)]">
  <aside
    class="hidden border-r border-border bg-surface lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:self-start lg:overflow-y-auto"
  >
    <a href={resolve('/')} class="flex h-14 items-center gap-2 px-4 text-lg font-semibold">
      <img src="/favicon.svg" alt="" width="28" height="28" class="size-7" />
      collab
    </a>
    <nav aria-label="Primary" class="flex flex-col gap-1 p-2">
      {#each navigation as item (item.href)}
        <a
          href={resolve(item.href)}
          aria-current={isCurrent(item.match) ? 'page' : undefined}
          class="flex min-h-11 items-center gap-3 rounded-md px-3 text-sm text-text-muted hover:bg-surface-raised hover:text-text aria-[current=page]:bg-surface-raised aria-[current=page]:text-text"
        >
          <item.icon size={18} aria-hidden="true" />
          {item.label}
        </a>
      {/each}
    </nav>
    <details class="px-2 pb-2" open>
      <summary
        class="flex min-h-11 cursor-pointer list-none items-center rounded-md px-3 text-sm text-text-muted hover:bg-surface-raised hover:text-text"
      >
        Projects
      </summary>
      {#if projects.loading && projects.items.length === 0}
        <p class="px-3 py-1 text-xs text-text-muted">Loading…</p>
      {:else if projects.items.length === 0}
        <p class="px-3 py-1 text-xs text-text-muted">No projects yet</p>
      {:else}
        <ul class="mt-1 list-none space-y-0.5 p-0">
          {#each projects.items.slice(0, 8) as project (project.id)}
            <li>
              <a
                href={`/projects/${project.id}`}
                aria-current={currentPath.startsWith(`/projects/${project.id}`)
                  ? 'page'
                  : undefined}
                class="flex min-h-9 items-center truncate rounded-md px-3 text-sm text-text-muted hover:bg-surface-raised hover:text-text aria-[current=page]:text-text"
              >
                {project.name}
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    </details>
    {#if session.isAdmin}
      <nav aria-label="Admin" class="mt-auto flex flex-col gap-1 border-t border-border p-2">
        <p class="px-3 py-1 text-xs font-medium tracking-wide text-text-muted uppercase">Admin</p>
        <a
          href={resolve('/admin/members')}
          aria-current={currentPath.startsWith('/admin/members') ? 'page' : undefined}
          class="flex min-h-11 items-center gap-3 rounded-md px-3 text-sm text-text-muted hover:bg-surface-raised hover:text-text aria-[current=page]:bg-surface-raised aria-[current=page]:text-text"
        >
          <Users size={18} aria-hidden="true" />
          Members
        </a>
        <a
          href="/admin/invites"
          aria-current={currentPath.startsWith('/admin/invites') ? 'page' : undefined}
          class="flex min-h-11 items-center gap-3 rounded-md px-3 text-sm text-text-muted hover:bg-surface-raised hover:text-text aria-[current=page]:bg-surface-raised aria-[current=page]:text-text"
        >
          <Mail size={18} aria-hidden="true" />
          Invites
        </a>
      </nav>
    {/if}
  </aside>

  <div class="flex min-h-dvh flex-col pb-20 lg:pb-0">
    <header
      class="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-bg px-4"
    >
      <a
        href={resolve('/')}
        class="flex shrink-0 items-center gap-2 text-lg font-semibold lg:hidden"
      >
        <img src="/favicon.svg" alt="" width="28" height="28" class="size-7" />
        collab
      </a>

      <SearchBox class="ml-auto w-full max-w-48 sm:max-w-xs" />

      <NotificationBell />

      <DropdownMenu label="Account menu" items={menuItems}>
        {#snippet trigger()}
          <span aria-hidden="true">
            <Avatar name={currentUser.name} src={currentUser.avatarUrl} />
          </span>
          <span class="sr-only">Account menu</span>
        {/snippet}
      </DropdownMenu>
    </header>

    <main id="main-content" tabindex="-1" class="mx-auto w-full max-w-5xl flex-1 p-4 lg:p-6">
      {@render children()}
    </main>
  </div>

  <nav
    aria-label="Mobile"
    class="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-border bg-surface lg:hidden"
  >
    {#each baseNavigation as item (item.href)}
      <a
        href={resolve(item.href)}
        aria-current={isCurrent(item.match) ? 'page' : undefined}
        class="flex min-h-14 flex-col items-center justify-center gap-1 text-xs text-text-muted aria-[current=page]:text-text"
      >
        <item.icon size={18} aria-hidden="true" />
        {item.label}
      </a>
    {/each}
  </nav>
</div>
