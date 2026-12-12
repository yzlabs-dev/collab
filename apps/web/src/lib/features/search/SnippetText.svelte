<!--
  Renders an API search snippet as text plus <mark> runs. No `{@html}`: markers
  are split in `snippet.ts` and rendered as elements/text nodes.
  Usage: <SnippetText snippet={hit.snippet} />
-->
<script lang="ts">
  import { snippetSegments } from './snippet';

  let { snippet, class: className = '' }: { snippet: string; class?: string } = $props();
</script>

<!-- prettier-ignore -->
<span class={className}>{#each snippetSegments(snippet) as segment, index (index)}{#if segment.highlighted}<mark class="rounded-sm bg-accent/25 text-text">{segment.text}</mark>{:else}{segment.text}{/if}{/each}</span>
