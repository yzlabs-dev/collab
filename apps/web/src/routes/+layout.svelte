<script lang="ts">
  import '../app.css';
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

{@render children()}
