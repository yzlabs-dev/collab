<!--
  Chat settings: local preferences that affect the chat workspace. Currently the
  screen-reader announcement toggle moved out of the channel sidebar.
-->
<script lang="ts">
  import { chatSettings } from '$lib/features/chat/settings.svelte';

  function toggleAnnouncements(event: Event): void {
    chatSettings.setAnnounceMessages((event.currentTarget as HTMLInputElement).checked);
  }
</script>

<svelte:head>
  <title>Chat · collab</title>
</svelte:head>

<h1 class="text-2xl font-semibold">Chat</h1>
<p class="mt-2 text-sm text-text-muted">Preferences for conversations in this browser.</p>

<div class="mt-6 rounded-xl bg-surface p-4">
  <label class="flex items-start gap-3">
    <input
      type="checkbox"
      class="mt-0.5 size-5 accent-accent"
      checked={chatSettings.announceMessages}
      onchange={toggleAnnouncements}
    />
    <span>
      <span class="block text-sm font-medium text-text">Announce new messages</span>
      <span class="mt-0.5 block text-xs text-text-muted">
        Screen readers announce new messages in the open channel.
      </span>
    </span>
  </label>
</div>
