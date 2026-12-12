<!--
  iOS/iPadOS install hint (push requires the installed Home Screen app).
  Shown once per device until dismissed; localStorage remembers the choice.
-->
<script lang="ts">
  import { isInstalledApp, isIosDevice } from './iOS';
  import { onMount } from 'svelte';

  const STORAGE_KEY = 'collab.pwa.iosInstallHintDismissed';

  let visible = $state(false);

  onMount(() => {
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      // Storage is unavailable; the hint still shows for this session.
    }
    visible = isIosDevice() && !isInstalledApp() && !dismissed;
  });

  function dismiss(): void {
    visible = false;
    try {
      localStorage.setItem(STORAGE_KEY, 'true');
    } catch {
      // Best effort; dismissal applies to this session only.
    }
  }
</script>

{#if visible}
  <aside
    aria-labelledby="ios-install-heading"
    class="mt-4 flex flex-wrap items-start gap-3 rounded-lg border border-border bg-surface p-4"
  >
    <div class="min-w-0 flex-1">
      <h2 id="ios-install-heading" class="text-sm font-medium">
        Install collab on this iPhone or iPad
      </h2>
      <p class="mt-1 text-sm text-text-muted">
        Open the Share menu in Safari, choose “Add to Home Screen”, then open collab from your Home
        Screen. Push notifications work only in the installed app on iOS and iPadOS.
      </p>
    </div>
    <button
      type="button"
      class="min-h-9 rounded-md px-2 text-sm text-text-muted hover:text-text"
      onclick={dismiss}
    >
      Dismiss
    </button>
  </aside>
{/if}
