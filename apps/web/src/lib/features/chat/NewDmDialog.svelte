<!--
  NewDmDialog: a member picker that get-or-creates the direct message channel.
-->
<script lang="ts">
  import type { ChannelDto, UserSummaryDto } from '@collab/shared';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import { chatApi } from './api';

  export interface NewDmDialogProps {
    open?: boolean;
    viewerId: string;
    oncreated: (channel: ChannelDto) => void;
  }

  let { open = $bindable(false), viewerId, oncreated }: NewDmDialogProps = $props();

  let users = $state<UserSummaryDto[]>([]);
  let search = $state('');
  let loading = $state(false);
  let error = $state('');
  let startingId = $state('');
  let wasOpen = false;

  const matches = $derived(
    users.filter(
      (user) =>
        user.id !== viewerId &&
        user.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
    ),
  );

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
      users = await chatApi.users();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load the member directory.';
    } finally {
      loading = false;
    }
  }

  async function start(user: UserSummaryDto): Promise<void> {
    startingId = user.id;
    error = '';
    try {
      const channel = await chatApi.getOrCreateDm(user.id);
      search = '';
      open = false;
      oncreated(channel);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not start the direct message.';
    } finally {
      startingId = '';
    }
  }
</script>

<Dialog bind:open title="New direct message" description="Pick a teammate to chat with.">
  <div class="space-y-3">
    <Input label="Search members" bind:value={search} placeholder="Search by name" />

    {#if loading}
      <p aria-busy="true" class="text-sm text-text-muted">Loading members…</p>
    {:else if error}
      <p role="alert" class="text-sm text-danger">{error}</p>
      <Button variant="secondary" onclick={() => void load()}>Try again</Button>
    {:else if matches.length === 0}
      <p class="text-sm text-text-muted">No members match that search.</p>
    {:else}
      <ul class="max-h-80 list-none space-y-1 overflow-y-auto p-0">
        {#each matches as user (user.id)}
          <li>
            <button
              type="button"
              class="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-sm text-text hover:bg-surface disabled:opacity-60"
              disabled={startingId !== ''}
              onclick={() => void start(user)}
            >
              <span class="truncate">{user.name}</span>
              <span class="text-xs text-text-muted">
                {startingId === user.id ? 'Starting…' : 'Message'}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</Dialog>
