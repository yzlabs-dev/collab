<!--
  App shell: desktop sidebar (232px / 56px rail), calm top bar, five-item
  mobile navigation. Pages opt into full bleed with `layout: 'bleed'` and into
  immersive mode with `immersive: true` in route data; `pageTitle`, `backHref`
  and `pageSize` tune the chrome.
-->
<script lang="ts">
  import type { MeUserDto } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import PageContainer, { type PageSize } from '$lib/components/ui/PageContainer.svelte';
  import { connectivity } from '$lib/features/pwa/connectivity.svelte';
  import MobileNav from '$lib/features/shell/MobileNav.svelte';
  import MobileSearch from '$lib/features/shell/MobileSearch.svelte';
  import Sidebar from '$lib/features/shell/Sidebar.svelte';
  import { shellChrome } from '$lib/features/shell/shell-chrome.svelte';
  import { shellState } from '$lib/features/shell/shell-state.svelte';
  import { sidebar } from '$lib/features/shell/sidebar.svelte';
  import TopBar from '$lib/features/shell/TopBar.svelte';
  import { projects } from '$lib/features/projects/store.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { channels } from '$lib/stores/channels.svelte';
  import { ws } from '$lib/ws/client';
  import { cx } from '$lib/utils/classes';
  import { onMount, type Snippet } from 'svelte';

  interface ShellPageData {
    layout?: 'default' | 'bleed';
    immersive?: boolean;
    pageTitle?: string;
    backHref?: string;
    pageSize?: PageSize;
  }

  let { data, children }: { data: { user: MeUserDto }; children: Snippet } = $props();

  const titles: ReadonlyArray<readonly [string, string]> = [
    ['/me/tasks', 'My tasks'],
    ['/me/todos', 'Todos'],
    ['/me/notes', 'Notes'],
    ['/me/documents', 'Documents'],
    ['/me/reminders', 'Reminders'],
    ['/me', 'My work'],
    ['/projects', 'Projects'],
    ['/chat', 'Chat'],
    ['/calendar', 'Calendar'],
    ['/search', 'Search'],
    ['/notifications', 'Notifications'],
    ['/settings/profile', 'Profile'],
    ['/settings/devices', 'Devices'],
    ['/settings/notifications', 'Notifications'],
    ['/settings/chat', 'Chat'],
    ['/settings', 'Settings'],
    ['/admin/members', 'Members'],
    ['/admin/invites', 'Invites'],
    ['/', 'Home'],
  ];

  let projectsRequested = false;
  let channelsRequested = false;
  let desktop = $state(false);
  let searchOpen = $state(false);
  let lastLocation = $state('');

  const currentUser = $derived(session.user ?? data.user);
  const currentPath = $derived(page.url.pathname);
  const shellData = $derived(page.data as unknown as ShellPageData);
  const bleed = $derived(shellData.layout === 'bleed');
  const immersive = $derived(shellData.immersive === true || shellChrome.immersive);
  const pageSize = $derived(shellData.pageSize ?? 'lg');

  const title = $derived.by(() => {
    if (shellChrome.title) return shellChrome.title;
    if (shellData.pageTitle) return shellData.pageTitle;
    let best = 'Not found';
    let bestLength = -1;
    for (const [prefix, label] of titles) {
      const matches =
        prefix === '/'
          ? currentPath === '/'
          : currentPath === prefix || currentPath.startsWith(`${prefix}/`);
      if (matches && prefix.length > bestLength) {
        best = label;
        bestLength = prefix.length;
      }
    }
    return best;
  });

  const backHref = $derived.by(() => {
    if (shellChrome.backHref) return shellChrome.backHref;
    if (shellData.backHref) return shellData.backHref;
    if (/^\/me\/(tasks|notes)\/[^/]+$/.test(currentPath)) return '/me';
    if (/^\/projects\/[^/]+\/(notes|tasks)\/[^/]+$/.test(currentPath)) {
      return currentPath.replace(/\/[^/]+$/, '');
    }
    if (/^\/chat\/[^/]+$/.test(currentPath)) return '/chat';
    if (/^\/settings\/(profile|devices|notifications|chat)$/.test(currentPath)) return '/settings';
    return null;
  });

  const showBack = $derived(immersive || backHref !== null);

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

  $effect(() => {
    document.title = `${title} · collab`;
  });

  $effect(() => {
    if (session.user && !projectsRequested) {
      projectsRequested = true;
      void projects.load();
    }
    if (session.user && !channelsRequested) {
      channelsRequested = true;
      void channels.load();
    }
  });

  $effect(() => {
    const location = `${page.url.pathname}${page.url.search}`;
    if (location !== lastLocation) {
      const previous = lastLocation;
      lastLocation = location;
      searchOpen = false;
      if (previous) {
        document.getElementById('main-content')?.focus();
      }
    }
  });

  onMount(() => {
    shellState.mounted = true;
    sidebar.init();
    const media = window.matchMedia('(min-width: 1024px)');
    desktop = media.matches;
    const onChange = (event: MediaQueryListEvent): void => {
      desktop = event.matches;
      if (!event.matches) searchOpen = false;
    };
    media.addEventListener('change', onChange);
    return () => {
      shellState.mounted = false;
      media.removeEventListener('change', onChange);
    };
  });
</script>

<div class="flex h-dvh overflow-hidden">
  <Sidebar collapsed={sidebar.collapsed} isAdmin={session.isAdmin} {currentPath} />

  <div class="flex min-w-0 flex-1 flex-col">
    <TopBar
      user={currentUser}
      {title}
      {desktop}
      {showBack}
      {backHref}
      onSearch={() => (searchOpen = true)}
    />

    {#if !connectivity.online}
      <div
        role="status"
        aria-live="polite"
        class="flex h-8 shrink-0 items-center justify-center border-b border-warning/30 bg-warning/15 px-4 text-xs text-warning"
      >
        You are offline. Changes can't be saved and messages will send when the connection returns.
      </div>
    {/if}

    <main
      id="main-content"
      tabindex="-1"
      class={cx(
        'min-h-0 flex-1',
        bleed ? 'overflow-hidden' : 'overflow-y-auto',
        !immersive && 'pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:pb-0',
      )}
    >
      {#if bleed}
        {@render children()}
      {:else}
        <PageContainer size={pageSize}>
          {@render children()}
        </PageContainer>
      {/if}
    </main>

    {#if !immersive}
      <MobileNav {currentPath} />
    {/if}
  </div>
</div>

{#if searchOpen}
  <MobileSearch bind:open={searchOpen} />
{/if}
