<!--
  BrowseChannelsDialog: joins workspace channels the member has not joined yet.
-->
<script lang="ts">
  import type { ChannelDto } from '@collab/shared';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import { chatApi } from './api';
  import { channelDisplayName } from './format';

  export interface BrowseChannelsDialogProps {
    open?: boolean;
    viewerId: string;
    onjoined: (channel: ChannelDto) => void;
  }

  let { open = $bindable(false), viewerId, onjoined }: BrowseChannelsDialogProps = $props();

  let available = $state<ChannelDto[]>([]);
  let loading = $state(false);
  let error = $state('');
  let joiningId = $state('');
  let wasOpen = false;

  $effect(() => {
    if (open && !wasOpen) {
      wasOpen = true;
      void load();
    }
    if (!open) wasOpen = false;
  });

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      available = await chatApi.browseChannels();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load channels.';
    } finally {
      loading = false;
    }
  }

  async function join(channel: ChannelDto): Promise<void> {
    joiningId = channel.id;
    error = '';
    try {
      const joined = await chatApi.joinChannel(channel.id);
      available = available.filter((item) => item.id !== channel.id);
      onjoined(joined);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not join the channel.';
    } finally {
      joiningId = '';
    }
  }
</script>

<Dialog
  bind:open
  title="Browse channels"
  description="Join a workspace channel to see its messages."
>
  {#if loading}
    <p aria-busy="true" class="text-sm text-text-muted">Loading channels…</p>
  {:else if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
    <Button variant="secondary" class="mt-2" onclick={() => void load()}>Try again</Button>
  {:else if available.length === 0}
    <p class="text-sm text-text-muted">You have already joined every workspace channel.</p>
  {:else}
    <ul class="max-h-96 list-none space-y-2 overflow-y-auto p-0">
      {#each available as channel (channel.id)}
        <li class="flex flex-wrap items-center gap-2 rounded-md border border-border p-2">
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-text">
              {channelDisplayName(channel, viewerId)}
            </p>
            {#if channel.topic}
              <p class="truncate text-xs text-text-muted">{channel.topic}</p>
            {/if}
            <p class="text-xs text-text-muted">
              {channel.members.length}
              {channel.members.length === 1 ? 'member' : 'members'}
            </p>
          </div>
          <Button
            variant="secondary"
            loading={joiningId === channel.id}
            onclick={() => void join(channel)}
          >
            Join
          </Button>
        </li>
      {/each}
    </ul>
  {/if}
</Dialog>
