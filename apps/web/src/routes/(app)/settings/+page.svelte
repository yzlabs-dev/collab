<script lang="ts">
  import IosInstallHint from '$lib/features/pwa/IosInstallHint.svelte';
  import { resolve } from '$app/paths';
  import { ChevronRight } from 'lucide-svelte';

  const sections = [
    {
      href: resolve('/settings/profile'),
      label: 'Profile',
      description: 'Name and timezone.',
    },
    {
      href: resolve('/settings/appearance'),
      label: 'Appearance',
      description: 'Theme and accent colour, saved on this device.',
    },
    {
      href: resolve('/settings/notifications'),
      label: 'Notifications',
      description: 'Channels, muted projects, push and subscribed devices.',
    },
    {
      href: resolve('/settings/devices'),
      label: 'Devices',
      description: 'Review and revoke sessions.',
    },
    {
      href: resolve('/settings/chat'),
      label: 'Chat',
      description: 'Screen-reader announcements for new messages.',
    },
  ];
</script>

<svelte:head>
  <title>Settings · collab</title>
</svelte:head>

<h1 class="text-2xl font-semibold">Settings</h1>
<p class="mt-2 text-sm text-text-muted">Manage your profile, devices and notifications.</p>
<IosInstallHint />

<ul class="mt-6 list-none divide-y divide-line rounded-xl bg-surface p-0">
  {#each sections as section (section.href)}
    <li>
      <a
        href={section.href}
        class="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-surface-hover"
      >
        <span class="min-w-0 flex-1">
          <span class="block text-sm font-medium text-text">{section.label}</span>
          <span class="mt-0.5 block text-xs text-text-muted">{section.description}</span>
        </span>
        <ChevronRight size={18} aria-hidden="true" class="shrink-0 text-text-subtle" />
      </a>
    </li>
  {/each}
</ul>
