<!--
  SeenBy: "Seen by" avatar stack for the latest read position in DMs and
  channels with at most ten members. Names are exposed as an accessible label.
-->
<script lang="ts">
  import type { ChannelMemberSummary } from '@collab/shared';
  import Avatar from '$lib/components/ui/Avatar.svelte';

  export interface SeenByProps {
    users: ChannelMemberSummary[];
  }

  let { users }: SeenByProps = $props();

  const names = $derived(users.map((user) => user.name).join(', '));
</script>

{#if users.length > 0}
  <div class="flex items-center justify-end gap-1.5 px-2 py-0.5" data-testid="seen-by">
    <span class="text-xs text-text-muted">Seen by</span>
    <span class="flex items-center -space-x-1" aria-label={`Seen by ${names}`} role="group">
      {#each users as user (user.userId)}
        <span title={user.name} class="rounded-full ring-2 ring-surface">
          <Avatar name={user.name} src={user.avatarUrl} class="size-4 text-[0.55rem]" />
        </span>
      {/each}
    </span>
  </div>
{/if}
