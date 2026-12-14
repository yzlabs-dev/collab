<!--
  TopBar: 52px mobile / 48px desktop. Mobile shows the page title and a
  full-screen search trigger; desktop shows the inline search field. Drill-down
  and immersive pages get a back arrow in place of the title marker.
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import type { MeUserDto } from '@collab/shared';
  import { ArrowLeft, Search } from 'lucide-svelte';
  import NotificationBell from '$lib/features/notifications/NotificationBell.svelte';
  import SearchBox from '$lib/features/search/SearchBox.svelte';
  import { shellChrome } from './shell-chrome.svelte';
  import AccountMenu from './AccountMenu.svelte';

  export interface TopBarProps {
    user: MeUserDto;
    title: string;
    desktop: boolean;
    showBack: boolean;
    backHref?: string | null;
    onSearch: () => void;
  }

  let { user, title, desktop, showBack, backHref = null, onSearch }: TopBarProps = $props();

  function goBack(): void {
    if (backHref) {
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- route data provides an already resolved path
      void goto(backHref);
    } else {
      history.back();
    }
  }
</script>

<header
  class="sticky top-0 z-30 flex h-13 shrink-0 items-center gap-2 border-b border-line bg-bg px-3 lg:h-12 lg:px-4"
>
  {#if showBack}
    <button
      type="button"
      aria-label="Back"
      onclick={goBack}
      class="-ml-1 grid size-9 shrink-0 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text coarse:size-10 lg:hidden"
    >
      <ArrowLeft size={18} aria-hidden="true" />
    </button>
  {/if}

  <p class="min-w-0 truncate text-sm font-semibold text-text lg:hidden">{title}</p>

  {#if !desktop && shellChrome.actions}
    <div class="flex shrink-0 items-center gap-0.5">
      {@render shellChrome.actions()}
    </div>
  {/if}

  {#if desktop}
    <SearchBox hint class="w-full max-w-80" />
  {/if}

  <div class="ml-auto flex shrink-0 items-center gap-1">
    {#if !desktop}
      <button
        type="button"
        aria-label="Search"
        onclick={onSearch}
        class="grid size-8 place-items-center rounded-md text-text-muted hover:bg-surface-hover hover:text-text coarse:size-10"
      >
        <Search size={18} aria-hidden="true" />
      </button>
    {/if}
    <NotificationBell />
    <AccountMenu {user} />
  </div>
</header>
