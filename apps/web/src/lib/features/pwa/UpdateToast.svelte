<!--
  Update toast: appears when a new service worker is waiting. The new version
  activates only after the user chooses Reload; unsaved composer/editor work
  asks for confirmation first.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import { unsavedDrafts } from './drafts.svelte';
  import { updates } from './updates.svelte';
  import { onMount } from 'svelte';

  onMount(() => updates.start());

  function reload(): void {
    if (
      unsavedDrafts.hasDrafts &&
      !window.confirm('You have unsent changes. Reload and discard them?')
    ) {
      return;
    }
    updates.apply();
  }
</script>

{#if updates.available}
  <div
    role="status"
    aria-live="polite"
    class="fixed inset-x-3 bottom-20 z-50 mx-auto flex max-w-md flex-wrap items-center gap-3 rounded-lg border border-info bg-surface-raised px-4 py-3 shadow-md lg:bottom-4"
  >
    <p class="min-w-0 flex-1 text-sm">
      New version available
      <span class="block text-xs text-text-muted">
        Reload to use the latest version. Your drafts stay open until you choose.
      </span>
    </p>
    <div class="flex items-center gap-2">
      <Button onclick={reload}>Reload</Button>
      <button
        type="button"
        class="min-h-9 rounded-md px-2 text-sm text-text-muted hover:text-text"
        onclick={() => updates.dismiss()}
      >
        Not now
      </button>
    </div>
  </div>
{/if}
