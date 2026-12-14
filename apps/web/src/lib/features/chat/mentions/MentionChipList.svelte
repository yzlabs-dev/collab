<!--
  MentionChipList: chips for tokens present in a composer body. The remove
  button deletes the token from the text; labels are resolved via the shared
  batched cache.
-->
<script lang="ts">
  import {
    buildMentionToken,
    mentionKey,
    type MentionResolvedDto,
    type MentionToken,
  } from '@collab/shared';
  import { cx } from '$lib/utils/classes';
  import { mentionResolveCache } from './cache.svelte';

  export interface MentionChipListProps {
    tokens: MentionToken[];
    onremove?: (token: MentionToken) => void;
  }

  let { tokens, onremove }: MentionChipListProps = $props();

  interface Chip {
    token: MentionToken;
    resolved: MentionResolvedDto | undefined;
  }

  const chips = $derived.by(() => {
    const list: Chip[] = [];
    for (const token of tokens) {
      list.push({ token, resolved: mentionResolveCache.get(token.type, token.id) });
    }
    return list;
  });

  $effect(() => {
    mentionResolveCache.ensure(tokens);
  });

  function label(chip: Chip): string {
    if (!chip.resolved) return buildMentionToken(chip.token.type, chip.token.id);
    if (!chip.resolved.accessible) return 'Private item';
    return `@${chip.resolved.label ?? chip.token.type}`;
  }
</script>

{#if tokens.length > 0}
  <ul class="mb-1 flex list-none flex-wrap gap-1 p-0" aria-label="Mentions in this message">
    {#each chips as chip (mentionKey(chip.token.type, chip.token.id))}
      <li
        class={cx(
          'inline-flex items-center gap-1 rounded-sm px-1 text-xs font-medium',
          chip.resolved?.accessible === false
            ? 'bg-surface text-text-muted italic'
            : 'bg-surface-raised text-accent-fg',
        )}
      >
        <span>{label(chip)}</span>
        {#if onremove}
          <button
            type="button"
            class="rounded-sm px-0.5 text-text-muted hover:text-text"
            aria-label={`Remove ${label(chip)} mention`}
            onclick={() => onremove?.(chip.token)}
          >
            ×
          </button>
        {/if}
      </li>
    {/each}
  </ul>
{/if}
