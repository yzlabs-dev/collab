<script lang="ts">
  import NotesShell from '$lib/features/notes/NotesShell.svelte';
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();
</script>

<NotesShell scope="personal" title="My notes">{@render children()}</NotesShell>
