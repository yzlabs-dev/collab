<script lang="ts">
  import '../app.css';
  import '$lib/features/pwa/install.svelte';
  import UpdateToast from '$lib/features/pwa/UpdateToast.svelte';
  import { connectivity } from '$lib/features/pwa/connectivity.svelte';
  import { shellState } from '$lib/features/shell/shell-state.svelte';
  import { initTheme } from '$lib/stores/theme.svelte';
  import { onMount, type Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();

  onMount(initTheme);
</script>

<a
  href="#main-content"
  class="sr-only rounded-md bg-accent px-4 py-2 text-accent-text focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
>
  Skip to content
</a>

{#if !connectivity.online && !shellState.mounted}
  <div
    role="status"
    aria-live="polite"
    class="sticky top-0 z-50 flex h-8 items-center justify-center border-b border-warning/30 bg-warning/15 px-4 text-xs text-warning"
  >
    You are offline. Changes can't be saved and messages will send when the connection returns.
  </div>
{/if}

{@render children()}

<UpdateToast />
