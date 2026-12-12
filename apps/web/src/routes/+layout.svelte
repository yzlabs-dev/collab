<script lang="ts">
  import '../app.css';
  import '$lib/features/pwa/install.svelte';
  import OfflineBanner from '$lib/features/pwa/OfflineBanner.svelte';
  import UpdateToast from '$lib/features/pwa/UpdateToast.svelte';
  import { connectivity } from '$lib/features/pwa/connectivity.svelte';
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

{#if !connectivity.online}
  <div class="sticky top-0 z-50 px-3 py-2">
    <OfflineBanner />
  </div>
{/if}

{@render children()}

<UpdateToast />
