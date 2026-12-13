<!--
  MarkdownEditor: textarea plus live sanitized preview. Replaceable by Tiptap later.
  Keyboard: native textarea; preview is read-only text.
  Usage: <MarkdownEditor label="Description" bind:value={description} />
-->
<script lang="ts">
  import Markdown from '$lib/components/Markdown.svelte';
  import { cx } from '$lib/utils/classes';

  export interface MarkdownEditorProps {
    value?: string;
    label?: string;
    id?: string;
    disabled?: boolean;
    error?: string;
    class?: string;
    oninput?: (event: Event) => void;
    onblur?: (event: FocusEvent) => void;
  }

  let {
    value = $bindable(''),
    label = 'Description',
    id,
    disabled = false,
    error,
    class: className = '',
    oninput,
    onblur,
  }: MarkdownEditorProps = $props();

  const generatedId = $props.id();
  const editorId = $derived(id ?? `markdown-${generatedId}`);
  const errorId = $derived(`${editorId}-error`);
</script>

<div class={cx('flex flex-col gap-2', className)}>
  <label for={editorId} class="text-sm font-medium text-text">{label}</label>
  <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
    <textarea
      id={editorId}
      bind:value
      {disabled}
      {oninput}
      {onblur}
      rows="8"
      class={cx(
        'min-h-48 w-full rounded-md border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted',
        error ? 'border-danger' : 'border-border',
      )}
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? errorId : undefined}
      placeholder="Write Markdown…"
      spellcheck="true"></textarea>
    <div class="min-h-48 rounded-md border border-border bg-surface p-3">
      <p class="mb-1 text-xs font-medium tracking-wide text-text-muted uppercase">Preview</p>
      {#if value.trim()}
        <Markdown source={value} />
      {:else}
        <p class="text-sm text-text-muted">Nothing to preview yet.</p>
      {/if}
    </div>
  </div>
  {#if error}
    <p id={errorId} class="text-sm text-danger">{error}</p>
  {/if}
</div>
