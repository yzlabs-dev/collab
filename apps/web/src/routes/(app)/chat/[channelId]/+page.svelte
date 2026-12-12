<script lang="ts">
  import ChatWorkspace from '$lib/features/chat/ChatWorkspace.svelte';
  import { page } from '$app/state';

  // The SPA fallback serves this route directly, so the path is the reliable
  // source for the channel id in both direct loads and client transitions.
  const channelId = $derived(
    decodeURIComponent(page.url.pathname.split('/').filter(Boolean).at(-1) ?? ''),
  );
  const around = $derived(page.url.searchParams.get('around'));
</script>

<svelte:head>
  <title>Chat · collab</title>
</svelte:head>

<ChatWorkspace selectedId={channelId} {around} />
