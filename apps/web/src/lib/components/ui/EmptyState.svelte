<!--
  EmptyState: icon, title, description and an optional action slot.
  Keyboard: any action passed in the snippet keeps its own native behaviour.
  Usage: <EmptyState title="No projects yet" description="Create one to start.">{#snippet action()}...{/snippet}</EmptyState>
-->
<script lang="ts">
  import type { Snippet } from 'svelte';

  export interface EmptyStateProps {
    title: string;
    description?: string;
    icon?: Snippet;
    action?: Snippet;
    class?: string;
  }

  let { title, description, icon, action, class: className = '' }: EmptyStateProps = $props();
</script>

<section
  class={`flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface px-6 py-12 text-center ${className}`}
>
  {#if icon}
    <div class="mb-3 text-text-muted" aria-hidden="true">{@render icon()}</div>
  {/if}
  <h2 class="text-base font-semibold text-text">{title}</h2>
  {#if description}
    <p class="mt-1 max-w-sm text-sm text-text-muted">{description}</p>
  {/if}
  {#if action}
    <div class="mt-4">{@render action()}</div>
  {/if}
</section>
