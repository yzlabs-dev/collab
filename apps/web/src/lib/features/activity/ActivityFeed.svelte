<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { groupActivityItems, type ActivityItemDto } from '@collab/shared';
  import { loadActivity } from './api';
  import ActivityItem from './ActivityItem.svelte';

  interface Props {
    scope: 'project' | 'personal';
    projectId?: string;
    limit?: number;
    showLoadMore?: boolean;
    emptyTitle?: string;
    emptyDescription?: string;
    compact?: boolean;
  }

  let {
    scope,
    projectId = '',
    limit = 20,
    showLoadMore = true,
    emptyTitle = 'No recent activity',
    emptyDescription = 'Updates will appear here.',
    compact = false,
  }: Props = $props();

  let items = $state<ActivityItemDto[]>([]);
  let nextCursor = $state<string | null>(null);
  let loading = $state(true);
  let loadingMore = $state(false);
  let error = $state('');
  let loadedKey = '';

  const groups = $derived(groupActivityItems(items));

  $effect(() => {
    const key = `${scope}:${projectId}:${limit}`;
    if (key === loadedKey) return;
    loadedKey = key;
    void reset();
  });

  async function reset(): Promise<void> {
    items = [];
    nextCursor = null;
    error = '';
    if (scope === 'project' && !projectId) {
      loading = false;
      return;
    }
    loading = true;
    try {
      const page = await loadActivity({ scope, projectId, limit });
      items = page.items;
      nextCursor = page.nextCursor;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load activity.';
    } finally {
      loading = false;
    }
  }

  async function loadMore(): Promise<void> {
    if (!nextCursor || loadingMore) return;
    loadingMore = true;
    error = '';
    try {
      const page = await loadActivity({ scope, projectId, cursor: nextCursor, limit });
      items = [...items, ...page.items];
      nextCursor = page.nextCursor;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load more activity.';
    } finally {
      loadingMore = false;
    }
  }
</script>

{#if loading}
  <div role="status" aria-busy="true" aria-label="Loading activity" class="space-y-2">
    <Skeleton class="h-10 w-full" />
    <Skeleton class="h-10 w-full" />
    <Skeleton class="h-10 w-3/4" />
  </div>
{:else if error && items.length === 0}
  <div role="alert" class="space-y-2">
    <p class="text-sm text-danger">{error}</p>
    <Button variant="secondary" onclick={() => void reset()}>Try again</Button>
  </div>
{:else if items.length === 0 && !nextCursor}
  <EmptyState
    title={emptyTitle}
    description={emptyDescription}
    class="border-0 bg-transparent py-6"
  />
{:else}
  {#if error}
    <p role="alert" class="mb-2 text-sm text-danger">{error}</p>
  {/if}
  {#if groups.length > 0}
    <ul class="m-0 list-none divide-y divide-border p-0" aria-label="Activity">
      {#each groups as group (group.id)}
        <ActivityItem {group} {compact} />
      {/each}
    </ul>
  {/if}
  {#if showLoadMore && nextCursor}
    <Button variant="secondary" class="mt-3" onclick={() => void loadMore()} disabled={loadingMore}>
      {loadingMore ? 'Loading…' : 'Load more'}
    </Button>
  {/if}
{/if}
