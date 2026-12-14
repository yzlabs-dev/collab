<!--
  Settings layout: desktop shows a section nav beside the content. On mobile a
  subpage shows a back link to the settings list; the list itself renders alone.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import { ChevronLeft } from 'lucide-svelte';
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();

  const sections = [
    { href: resolve('/settings/profile'), label: 'Profile' },
    { href: resolve('/settings/appearance'), label: 'Appearance' },
    { href: resolve('/settings/notifications'), label: 'Notifications' },
    { href: resolve('/settings/devices'), label: 'Devices' },
    { href: resolve('/settings/chat'), label: 'Chat' },
  ];

  const isIndex = $derived(page.url.pathname === '/settings' || page.url.pathname === '/settings/');
  const current = $derived(
    sections.find((section) => page.url.pathname === section.href)?.href ?? '',
  );
</script>

{#if isIndex}
  {@render children()}
{:else}
  <div class="mx-auto flex max-w-4xl flex-col gap-6 lg:flex-row lg:gap-10">
    <nav aria-label="Settings" class="hidden w-44 shrink-0 lg:block">
      <ul class="sticky top-6 list-none space-y-0.5 p-0">
        {#each sections as section (section.href)}
          <li>
            <a
              href={section.href}
              aria-current={current === section.href ? 'page' : undefined}
              class="flex h-9 items-center rounded-md px-2.5 text-sm text-text-muted hover:bg-surface-hover hover:text-text aria-[current=page]:bg-surface aria-[current=page]:text-text"
            >
              {section.label}
            </a>
          </li>
        {/each}
      </ul>
    </nav>
    <div class="min-w-0 flex-1">
      <a
        href={resolve('/settings')}
        class="mb-3 inline-flex items-center gap-1 text-sm text-text-muted hover:text-text lg:hidden"
      >
        <ChevronLeft size={16} aria-hidden="true" />
        Settings
      </a>
      <div class="max-w-2xl">
        {@render children()}
      </div>
    </div>
  </div>
{/if}
