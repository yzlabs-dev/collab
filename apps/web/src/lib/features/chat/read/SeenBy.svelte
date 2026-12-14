<!--
  SeenBy: 16px avatar stack under the latest read position in DMs and channels
  with at most ten members. Names are exposed through the group label and each
  avatar's title.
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
  <div class="flex justify-end px-4 py-0.5" data-testid="seen-by">
    <span class="flex items-center -space-x-1" role="group" aria-label={`Seen by ${names}`}>
      {#each users as user (user.userId)}
        <span title={user.name} class="rounded-full ring-2 ring-bg">
          <Avatar name={user.name} src={user.avatarUrl} class="size-4 text-[0.5rem]" />
        </span>
      {/each}
    </span>
  </div>
{/if}
