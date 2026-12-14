<!--
  MobileNav: five fixed bottom items with safe-area padding. Chat carries the
  live unread count; immersive screens hide the whole bar.
-->
<script lang="ts">
  import { resolve } from '$app/paths';
  import { channels } from '$lib/stores/channels.svelte';
  import { chatUnreadTotal } from '$lib/features/chat/read/badges';
  import { Calendar, FolderKanban, House, MessageSquare, UserRound } from 'lucide-svelte';

  export interface MobileNavProps {
    currentPath: string;
  }

  let { currentPath }: MobileNavProps = $props();

  const items = [
    { href: '/', match: '/', label: 'Home', icon: House },
    { href: '/chat', match: '/chat', label: 'Chat', icon: MessageSquare },
    { href: '/projects', match: '/projects', label: 'Projects', icon: FolderKanban },
    { href: '/calendar', match: '/calendar', label: 'Calendar', icon: Calendar },
    { href: '/me', match: '/me', label: 'Me', icon: UserRound },
  ] as const;

  const unread = $derived(chatUnreadTotal(channels.items));
  const unreadLabel = $derived(unread > 99 ? '99+' : String(unread));

  function isCurrent(match: string): boolean {
    return match === '/' ? currentPath === '/' : currentPath.startsWith(match);
  }
</script>

<nav
  aria-label="Mobile"
  class="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
>
  {#each items as item (item.href)}
    <a
      href={resolve(item.href)}
      aria-current={isCurrent(item.match) ? 'page' : undefined}
      aria-label={item.label === 'Chat' && unread > 0 ? `Chat, ${unread} unread` : item.label}
      class="relative flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] text-text-muted aria-[current=page]:text-accent-fg"
    >
      {#if isCurrent(item.match)}
        <span aria-hidden="true" class="absolute inset-x-6 top-0 h-0.5 rounded-full bg-accent"
        ></span>
      {/if}
      <span class="relative">
        <item.icon size={22} aria-hidden="true" />
        {#if item.label === 'Chat' && unread > 0}
          <span
            aria-hidden="true"
            class="absolute -right-2 -top-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-danger-solid px-1 text-[10px] font-semibold leading-4 text-text-inverse"
          >
            {unreadLabel}
          </span>
        {/if}
      </span>
      {item.label}
    </a>
  {/each}
</nav>
