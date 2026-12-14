<!--
  Top-bar global search. `/` focuses it from anywhere; typing is debounced and
  shows the top five matches. Arrow keys move, Enter opens the active result or
  the full results page, Escape closes the dropdown.
-->
<script lang="ts">
  import type { SearchHitDto } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import Kbd from '$lib/components/ui/Kbd.svelte';
  import { Search as SearchIcon } from 'lucide-svelte';
  import { onDestroy } from 'svelte';
  import { searchApi } from './api';
  import { hitHref, SEARCH_TYPE_LABELS } from './links';
  import SnippetText from './SnippetText.svelte';

  export interface SearchBoxProps {
    class?: string;
    /** Shows the `/` shortcut hint inside the field (desktop top bar). */
    hint?: boolean;
    /** Focuses the field on mount (mobile search sheet). */
    autofocus?: boolean;
  }

  let { class: className = '', hint = false, autofocus = false }: SearchBoxProps = $props();

  let root = $state<HTMLDivElement | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let query = $state('');
  let results = $state<SearchHitDto[]>([]);
  let open = $state(false);
  let loading = $state(false);
  let error = $state('');
  let active = $state(-1);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let requestId = 0;
  let syncedUrlQuery = '';

  const generatedId = $props.id();
  const listId = `${generatedId}-results`;
  const hasQuery = $derived(query.trim().length >= 2);
  const optionId = (index: number): string => `${listId}-option-${index}`;

  onDestroy(() => {
    if (timer !== undefined) clearTimeout(timer);
    requestId += 1;
  });

  $effect(() => {
    if (autofocus) input?.focus();
  });

  // When the results page is opened or its ?q changes, mirror it in the box.
  $effect(() => {
    const url = page.url;
    if (url.pathname !== '/search') return;
    const urlQuery = url.searchParams.get('q') ?? '';
    if (urlQuery === syncedUrlQuery) return;
    syncedUrlQuery = urlQuery;
    query = urlQuery;
    // The dropdown re-queries on the next keystroke; never show stale matches.
    results = [];
    loading = false;
    error = '';
  });

  function scheduleSearch(): void {
    if (timer !== undefined) clearTimeout(timer);
    if (!hasQuery) {
      results = [];
      loading = false;
      error = '';
      return;
    }
    loading = true;
    error = '';
    timer = setTimeout(() => void runSearch(), 200);
  }

  async function runSearch(): Promise<void> {
    const term = query.trim();
    if (term.length < 2) return;
    const id = ++requestId;
    try {
      const response = await searchApi.search({ q: term, limit: 5 });
      if (id !== requestId) return;
      results = response.groups.flatMap((group) => group.items).slice(0, 5);
    } catch {
      if (id !== requestId) return;
      results = [];
      error = 'Search is unavailable right now.';
    } finally {
      if (id === requestId) loading = false;
    }
  }

  function onInput(event: Event): void {
    query = (event.currentTarget as HTMLInputElement).value;
    open = true;
    active = -1;
    scheduleSearch();
  }

  function closeDropdown(): void {
    open = false;
    active = -1;
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      if (results.length === 0) return;
      event.preventDefault();
      open = true;
      active = active < 0 ? 0 : (active + 1) % results.length;
    } else if (event.key === 'ArrowUp') {
      if (results.length === 0) return;
      event.preventDefault();
      open = true;
      active = active <= 0 ? results.length - 1 : active - 1;
    } else if (event.key === 'Escape') {
      if (!open) return;
      event.preventDefault();
      closeDropdown();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const hit = results[active];
      closeDropdown();
      if (hit) void goto(hitHref(hit));
      else if (hasQuery) void goto(`/search?q=${encodeURIComponent(query.trim())}`);
    }
  }

  function onFocusOut(): void {
    // Defer so a click on a result still lands before the dropdown unmounts.
    setTimeout(() => {
      if (!root) return;
      if (root.contains(document.activeElement)) return;
      closeDropdown();
    }, 0);
  }

  function onWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    const typing =
      target?.isContentEditable ||
      target?.tagName === 'TEXTAREA' ||
      target?.tagName === 'SELECT' ||
      (target?.tagName === 'INPUT' &&
        !['checkbox', 'radio', 'button', 'submit', 'reset'].includes(
          (target as HTMLInputElement).type,
        ));
    if (typing) return;
    event.preventDefault();
    input?.focus();
    input?.select();
  }
</script>

<svelte:window onkeydown={onWindowKeydown} />

<div class={`relative ${className}`} bind:this={root}>
  <SearchIcon
    size={16}
    aria-hidden="true"
    class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
  />
  <input
    bind:this={input}
    type="search"
    role="combobox"
    aria-label="Search"
    aria-autocomplete="list"
    aria-expanded={open}
    aria-controls={listId}
    aria-activedescendant={active >= 0 ? optionId(active) : undefined}
    aria-keyshortcuts="/"
    autocomplete="off"
    placeholder="Search"
    value={query}
    oninput={onInput}
    onkeydown={onKeydown}
    onfocusout={onFocusOut}
    onfocus={() => {
      if (hasQuery) open = true;
    }}
    class="h-9 w-full rounded-md border border-border bg-surface pl-9 text-sm text-text placeholder:text-text-muted coarse:h-11 {hint
      ? 'pr-10'
      : 'pr-3'}"
  />

  {#if hint}
    <span
      class="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 lg:block"
      aria-hidden="true"
    >
      <Kbd>/</Kbd>
    </span>
  {/if}

  {#if open && hasQuery}
    <div
      class="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-md border border-line bg-surface shadow-lg"
    >
      {#if loading}
        <p role="status" class="px-3 py-2 text-sm text-text-muted">Searching…</p>
      {:else if error}
        <p role="alert" class="px-3 py-2 text-sm text-danger">{error}</p>
      {:else if results.length === 0}
        <p class="px-3 py-2 text-sm text-text-muted">No matches yet.</p>
      {/if}

      {#if results.length > 0}
        <div id={listId} role="listbox" aria-label="Search results" class="p-1">
          {#each results as result, index (result.type + result.id)}
            <a
              id={optionId(index)}
              role="option"
              aria-selected={active === index}
              href={hitHref(result)}
              tabindex="-1"
              onmouseenter={() => (active = index)}
              class={`flex min-h-11 flex-col gap-0.5 rounded-sm px-3 py-2 text-sm text-text ${
                active === index ? 'bg-surface-raised' : ''
              }`}
            >
              <span class="flex items-baseline justify-between gap-3">
                <span class="truncate font-medium">{result.title}</span>
                <span class="shrink-0 text-xs text-text-muted">
                  {SEARCH_TYPE_LABELS[result.type]}
                </span>
              </span>
              {#if result.snippet}
                <SnippetText
                  snippet={result.snippet}
                  class="line-clamp-2 text-xs text-text-muted"
                />
              {/if}
            </a>
          {/each}
        </div>
      {/if}

      <a
        href={`/search?q=${encodeURIComponent(query.trim())}`}
        class="block border-t border-border px-3 py-2 text-sm font-medium text-accent-fg hover:bg-surface-raised"
      >
        All results for “{query.trim()}”
      </a>
    </div>
  {/if}
</div>
