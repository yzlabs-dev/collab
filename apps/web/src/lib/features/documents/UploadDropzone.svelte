<!--
  UploadDropzone: drag-and-drop and keyboard file picker in one region.
  Files are pre-checked in the browser (25 MB and obviously blocked types) and
  friendly errors are shown inline. Keyboard: Tab to "Choose files", Enter/Space
  opens the native picker; dropping is an alternative, never the only way.
  Usage: <UploadDropzone disabled={readOnly} onselect={(files) => queue(files)} />
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import { validateUploadFiles } from '$lib/features/documents/validation';
  import { cx } from '$lib/utils/classes';
  import { Upload } from 'lucide-svelte';

  export interface UploadDropzoneProps {
    disabled?: boolean;
    onselect: (files: File[]) => void;
    class?: string;
  }

  let { disabled = false, onselect, class: className = '' }: UploadDropzoneProps = $props();

  const id = $props.id();
  let input = $state<HTMLInputElement | null>(null);
  let errors = $state<string[]>([]);
  let dragging = $state(false);

  function accept(list: FileList | null): void {
    if (disabled || !list || list.length === 0) return;
    const result = validateUploadFiles(list);
    errors = result.rejected.map((item) => item.message);
    if (result.accepted.length > 0) onselect(result.accepted);
  }

  function onDragOver(event: DragEvent): void {
    if (disabled) return;
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    dragging = true;
  }

  function onDragLeave(event: DragEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && (event.currentTarget as Node).contains(next)) return;
    dragging = false;
  }

  function onDrop(event: DragEvent): void {
    event.preventDefault();
    dragging = false;
    if (disabled) return;
    accept(event.dataTransfer?.files ?? null);
  }
</script>

<div
  role="group"
  aria-label="File upload"
  class={cx(
    'rounded-lg border border-dashed bg-surface p-4 transition-colors',
    dragging ? 'border-accent bg-surface-raised' : 'border-border',
    disabled && 'opacity-60',
    className,
  )}
  aria-describedby={`${id}-hint`}
  ondragover={onDragOver}
  ondragleave={onDragLeave}
  ondrop={onDrop}
>
  <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
    <div class="flex min-w-0 flex-1 items-start gap-3">
      <span
        class="grid size-10 shrink-0 place-items-center rounded-md bg-surface-raised text-text-muted"
        aria-hidden="true"
      >
        <Upload size={20} />
      </span>
      <div class="min-w-0">
        <p class="text-sm font-medium">Drag files here or choose files</p>
        <p id={`${id}-hint`} class="text-xs text-text-muted">
          Up to 25 MB per file. Executables, scripts and web pages are blocked.
        </p>
      </div>
    </div>
    <input
      bind:this={input}
      type="file"
      multiple
      class="sr-only"
      aria-label="Choose files to upload"
      {disabled}
      tabindex="-1"
      onchange={(event) => {
        accept(event.currentTarget.files);
        event.currentTarget.value = '';
      }}
    />
    <Button variant="secondary" class="w-full sm:w-auto" {disabled} onclick={() => input?.click()}>
      <Upload size={16} aria-hidden="true" />
      Choose files
    </Button>
  </div>

  {#if errors.length > 0}
    <ul role="alert" class="mt-3 list-none space-y-1 p-0 text-sm text-danger">
      {#each errors as error (error)}
        <li>{error}</li>
      {/each}
    </ul>
  {/if}
</div>
