<script lang="ts">
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import { relativeTime } from '$lib/features/tasks/labels';
  import type { ActivityGroup } from '@collab/shared';
  import ActivityIcon from './ActivityIcon.svelte';

  interface Props {
    group: ActivityGroup;
    compact?: boolean;
  }

  let { group, compact = false }: Props = $props();

  const item = $derived(group.items[0]!);
  const relative = $derived(relativeTime(item.createdAt));
  const absolute = $derived(
    new Date(item.createdAt).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  );
  const iso = $derived(new Date(item.createdAt).toISOString());
</script>

<li class="group flex gap-3 py-3" data-activity-id={item.id}>
  <div class="flex shrink-0 items-start gap-2">
    <Avatar
      name={item.actor?.name ?? 'System'}
      src={item.actor?.avatarUrl ?? null}
      class={compact ? 'size-7' : 'size-8'}
    />
    <ActivityIcon type={item.type} size={compact ? 14 : 16} />
  </div>

  <div class="min-w-0 flex-1">
    <p class="text-sm leading-snug text-text">
      {#if item.entity.url}
        <a href={item.entity.url} class="underline-offset-2 hover:text-accent-fg hover:underline">
          {group.summary}
        </a>
      {:else}
        {group.summary}
      {/if}
    </p>
    <span class="relative mt-0.5 inline-flex">
      <time
        datetime={iso}
        title={absolute}
        aria-label={`${relative}, ${absolute}`}
        class="text-xs text-text-muted"
      >
        {relative}
      </time>
      <span
        role="tooltip"
        aria-hidden="true"
        class="pointer-events-none absolute bottom-full left-0 z-20 mb-1 hidden w-max max-w-56 rounded-md border border-line bg-surface-raised px-2 py-1 text-xs text-text shadow-sm group-hover:block group-focus-within:block"
      >
        {absolute}
      </span>
    </span>
  </div>
</li>
