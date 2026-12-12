<!--
  MarkdownView: read-only, sanitized Markdown (NOTE-01). The shared renderer
  runs marked + DOMPurify; `{@html}` never receives the raw Markdown.
  Keyboard: the rendered content is passive; links keep native tab behaviour.
  Usage: <MarkdownView markdown={note.bodyMd} />
-->
<script lang="ts">
  import './markdown.css';
  import { cx } from '$lib/utils/classes';
  import { renderMarkdown } from './render';

  export interface MarkdownViewProps {
    markdown: string;
    class?: string;
  }

  let { markdown, class: className = '' }: MarkdownViewProps = $props();

  const html = $derived(renderMarkdown(markdown));
</script>

{#if html}
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- html comes from DOMPurify in render.ts -->
  <div class={cx('markdown-body', className)}>{@html html}</div>
{/if}
