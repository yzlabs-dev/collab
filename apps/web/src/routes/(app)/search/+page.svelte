<script lang="ts">
  import type { SearchResponse, SearchType } from '@collab/shared';
  import { SEARCH_TYPES, isSearchType } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { projects } from '$lib/features/projects/store.svelte';
  import SearchResults from '$lib/features/search/SearchResults.svelte';
  import { searchApi } from '$lib/features/search/api';
  import { SEARCH_TYPE_LABELS } from '$lib/features/search/links';
  import { onMount } from 'svelte';
  import { SvelteURLSearchParams } from 'svelte/reactivity';

  function parseTypes(value: string): SearchType[] {
    const parsed = value.split(',').filter(isSearchType);
    return parsed.length > 0 ? parsed : [...SEARCH_TYPES];
  }

  const q = $derived(page.url.searchParams.get('q') ?? '');
  const typesParam = $derived(page.url.searchParams.get('types') ?? '');
  const projectId = $derived(page.url.searchParams.get('projectId') ?? '');
  const selectedTypes = $derived(parseTypes(typesParam));
  const requestKey = $derived(`${q}\u0000${typesParam}\u0000${projectId}`);

  let response = $state<SearchResponse | null>(null);
  let loading = $state(false);
  let error = $state('');
  let loadedKey = '';
  let requestId = 0;

  $effect(() => {
    const key = requestKey;
    const term = q.trim();
    if (term.length < 2) {
      requestId += 1;
      loadedKey = key;
      response = null;
      loading = false;
      error = '';
      return;
    }
    if (key === loadedKey) return;
    loadedKey = key;
    void load(term, selectedTypes, projectId);
  });

  onMount(() => {
    void projects.load();
  });

  async function load(term: string, types: SearchType[], project: string): Promise<void> {
    const id = ++requestId;
    loading = true;
    error = '';
    try {
      const result = await searchApi.search({
        q: term,
        types: types.length === SEARCH_TYPES.length ? undefined : types,
        projectId: project || undefined,
        limit: 10,
      });
      if (id === requestId) response = result;
    } catch (cause) {
      if (id !== requestId) return;
      response = null;
      error = cause instanceof Error ? cause.message : 'Search is unavailable right now.';
    } finally {
      if (id === requestId) loading = false;
    }
  }

  function updateParams(changes: Record<string, string | null>): void {
    const params = new SvelteURLSearchParams(page.url.searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') params.delete(key);
      else params.set(key, value);
    }
    const search = params.toString();
    void goto(`/search${search ? `?${search}` : ''}`, {
      replaceState: true,
      keepFocus: true,
      noScroll: true,
    });
  }

  function toggleType(type: SearchType, checked: boolean): void {
    const next = checked
      ? SEARCH_TYPES.filter((entry) => entry === type || selectedTypes.includes(entry))
      : selectedTypes.filter((entry) => entry !== type);
    if (next.length === 0) return;
    updateParams({
      types: next.length === SEARCH_TYPES.length ? null : next.join(','),
    });
  }
</script>

<svelte:head>
  <title>Search · collab</title>
</svelte:head>

<div class="space-y-5">
  <header class="space-y-1">
    <h1 class="text-2xl font-semibold">Search</h1>
    <p class="text-sm text-text-muted">
      Projects, tasks, notes, documents and messages you can access. Press
      <kbd class="rounded border border-border px-1.5 py-0.5 text-xs">/</kbd> to search from anywhere.
    </p>
  </header>

  <div class="flex flex-wrap items-end gap-4 rounded-lg border border-border bg-surface p-4">
    <fieldset class="min-w-0">
      <legend class="mb-2 text-sm font-medium text-text">Types</legend>
      <div class="flex flex-wrap gap-x-4 gap-y-2">
        {#each SEARCH_TYPES as type (type)}
          <label class="flex items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              class="size-4"
              checked={selectedTypes.includes(type)}
              onchange={(event) => toggleType(type, event.currentTarget.checked)}
            />
            {SEARCH_TYPE_LABELS[type]}
          </label>
        {/each}
      </div>
    </fieldset>

    <label class="flex flex-col gap-1 text-sm font-medium text-text">
      Project
      <select
        class="min-h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
        value={projectId}
        onchange={(event) => updateParams({ projectId: event.currentTarget.value || null })}
      >
        <option value="">All projects</option>
        {#each projects.items as project (project.id)}
          <option value={project.id}>{project.name}</option>
        {/each}
      </select>
    </label>
  </div>

  {#if q.trim().length < 2}
    <p class="rounded-md border border-border bg-surface p-4 text-sm text-text-muted">
      Type at least two characters in the search box to see results.
    </p>
  {:else}
    <SearchResults {response} {loading} {error} query={q} />
  {/if}
</div>
