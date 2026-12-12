<script lang="ts">
  import IosInstallHint from '$lib/features/pwa/IosInstallHint.svelte';
  import { resolve } from '$app/paths';
</script>

<svelte:head>
  <title>Settings · collab</title>
</svelte:head>

<h1 class="text-2xl font-semibold">Settings</h1>
<p class="mt-2 text-sm text-text-muted">Manage your profile, devices and notifications.</p>
<IosInstallHint />
<ul class="mt-6 grid gap-3 sm:grid-cols-2">
  <li>
    <a
      href={resolve('/settings/profile')}
      class="block rounded-lg border border-border bg-surface p-4 hover:bg-surface-raised"
    >
      <span class="font-medium">Profile</span>
      <span class="mt-1 block text-sm text-text-muted">Name, timezone and theme.</span>
    </a>
  </li>
  <li>
    <a
      href={resolve('/settings/devices')}
      class="block rounded-lg border border-border bg-surface p-4 hover:bg-surface-raised"
    >
      <span class="font-medium">Devices</span>
      <span class="mt-1 block text-sm text-text-muted">Review and revoke sessions.</span>
    </a>
  </li>
  <li>
    <a
      href={resolve('/settings/notifications')}
      class="block rounded-lg border border-border bg-surface p-4 hover:bg-surface-raised"
    >
      <span class="font-medium">Notifications</span>
      <span class="mt-1 block text-sm text-text-muted">
        Channels, muted projects, push and subscribed devices.
      </span>
    </a>
  </li>
</ul>
