<!--
  Grouped search results for /search. Arrow keys, Home and End move focus
  between result links; every item is a normal link to its resource.
-->
<script lang="ts">
  import type { SearchResponse } from '@collab/shared';
  import { hitContext, hitHref, SEARCH_TYPE_LABELS } from './links';
  import SnippetText from './SnippetText.svelte';

  let {
    response,
    loading = false,
    error = '',
    query = '',
  }: {
    response: SearchResponse | null;
    loading?: boolean;
    error?: string;
    query?: string;
  } = $props();

  let resultsRoot = $state<HTMLDivElement | null>(null);

  function onKeydown(event: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const links = [
      ...(resultsRoot?.querySelectorAll<HTMLAnchorElement>('a[data-search-result]') ?? []),
    ];
    if (links.length === 0) return;

    const current = links.indexOf(document.activeElement as HTMLAnchorElement);
    let next: number;
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % links.length;
    else if (event.key === 'ArrowUp')
      next = current < 0 ? links.length - 1 : (current - 1 + links.length) % links.length;
    else if (event.key === 'Home') next = 0;
    else next = links.length - 1;

    event.preventDefault();
    links[next]?.focus();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  bind:this={resultsRoot}
  role="region"
  aria-label="Search results"
  onkeydown={onKeydown}
  class="space-y-6"
>
  {#if loading}
    <p role="status" class="text-sm text-text-muted">Searching…</p>
  {:else if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
  {:else if response}
    <p class="text-sm text-text-muted" aria-live="polite">
      {response.total}
      {response.total === 1 ? 'result' : 'results'} for “{query}”
    </p>

    {#if response.total === 0}
      <p class="rounded-md border border-border bg-surface p-4 text-sm text-text-muted">
        No matches. Try a different word or widen the filters.
      </p>
    {:else}
      {#each response.groups as group (group.type)}
        {#if group.items.length > 0}
          <section aria-labelledby={`search-group-${group.type}`}>
            <h2 id={`search-group-${group.type}`} class="mb-2 text-base font-semibold">
              {SEARCH_TYPE_LABELS[group.type]}s
              <span class="text-sm font-normal text-text-muted">({group.items.length})</span>
            </h2>
            <ul class="m-0 list-none space-y-2 p-0">
              {#each group.items as item (item.type + item.id)}
                <li>
                  <a
                    href={hitHref(item)}
                    data-search-result
                    class="block rounded-lg border border-border bg-surface p-3 hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <span class="flex flex-wrap items-baseline justify-between gap-2">
                      <span class="font-medium text-text">{item.title}</span>
                      <span class="text-xs text-text-muted">{hitContext(item)}</span>
                    </span>
                    {#if item.snippet}
                      <SnippetText
                        snippet={item.snippet}
                        class="mt-1 block text-sm text-text-muted"
                      />
                    {/if}
                  </a>
                </li>
              {/each}
            </ul>
          </section>
        {/if}
      {/each}
    {/if}
  {/if}
</div>
