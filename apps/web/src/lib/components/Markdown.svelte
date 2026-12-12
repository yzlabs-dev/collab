<!--
  Markdown: sanitized HTML from user Markdown. Links open in a new tab.
  Keyboard: links and text are natively focusable/readable.
  Usage: <Markdown source={task.description} />
-->
<script lang="ts">
  import DOMPurify from 'dompurify';
  import { marked } from 'marked';
  import { cx } from '$lib/utils/classes';

  export interface MarkdownProps {
    source: string;
    class?: string;
  }

  let { source, class: className = '' }: MarkdownProps = $props();

  marked.use({ gfm: true, breaks: true });

  const html = $derived(
    DOMPurify.sanitize(marked.parse(source, { async: false }) as string, {
      USE_PROFILES: { html: true },
      ADD_ATTR: ['target', 'rel'],
    }),
  );
</script>

<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitized with DOMPurify above -->
<div class={cx('markdown text-sm text-text', className)}>{@html html}</div>

<style>
  .markdown :global(:is(h1, h2, h3)) {
    font-weight: 600;
    margin-block: 0.75em 0.35em;
  }
  .markdown :global(h1) {
    font-size: 1.25rem;
  }
  .markdown :global(h2) {
    font-size: 1.125rem;
  }
  .markdown :global(p) {
    margin-block: 0.5em;
  }
  .markdown :global(ul) {
    list-style: disc;
    padding-inline-start: 1.25rem;
    margin-block: 0.5em;
  }
  .markdown :global(ol) {
    list-style: decimal;
    padding-inline-start: 1.25rem;
    margin-block: 0.5em;
  }
  .markdown :global(code) {
    font-family: var(--font-mono);
    font-size: 0.875em;
    background: var(--surface);
    border-radius: var(--radius-sm);
    padding: 0.1em 0.3em;
  }
  .markdown :global(pre) {
    background: var(--surface);
    border-radius: var(--radius-md);
    padding: 0.75rem;
    overflow-x: auto;
  }
  .markdown :global(a) {
    color: var(--accent);
    text-decoration: underline;
  }
  .markdown :global(blockquote) {
    border-inline-start: 3px solid var(--border-strong);
    padding-inline-start: 0.75rem;
    color: var(--text-muted);
  }
</style>
