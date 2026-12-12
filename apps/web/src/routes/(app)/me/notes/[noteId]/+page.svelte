<script lang="ts">
  import NoteDocument from '$lib/features/notes/NoteDocument.svelte';
  import { page } from '$app/state';

  const noteId = $derived(page.params.noteId ?? '');
</script>

{#if noteId}
  <NoteDocument scope="personal" {noteId} />
{/if}
