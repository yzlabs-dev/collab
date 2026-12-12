<!--
  FolderNameDialog: create or rename a folder. The shared folder rules (sibling
  uniqueness, 200 character cap) are enforced by the API; this form gives
  inline feedback and keeps focus in the dialog.
  Keyboard: native form, Enter submits, Esc closes.
  Usage: <FolderNameDialog bind:open mode="create" onsubmit={create} />
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Input from '$lib/components/ui/Input.svelte';

  export interface FolderNameDialogProps {
    open?: boolean;
    mode: 'create' | 'rename';
    initialName?: string;
    parentName?: string | null;
    busy?: boolean;
    error?: string;
    onsubmit: (name: string) => void;
  }

  let {
    open = $bindable(false),
    mode,
    initialName = '',
    parentName = null,
    busy = false,
    error = '',
    onsubmit,
  }: FolderNameDialogProps = $props();

  let name = $state('');
  let localError = $state('');

  const title = $derived(mode === 'create' ? 'New folder' : 'Rename folder');
  const description = $derived(
    mode === 'create'
      ? parentName
        ? `Inside ${parentName}.`
        : 'At the top level of this scope.'
      : undefined,
  );

  $effect(() => {
    if (open) {
      name = initialName;
      localError = '';
    }
  });

  function submit(): void {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      localError = 'Enter a folder name.';
      return;
    }
    if (trimmed.length > 200) {
      localError = 'Keep the name under 200 characters.';
      return;
    }
    localError = '';
    onsubmit(trimmed);
  }
</script>

<Dialog bind:open {title} {description}>
  <form
    onsubmit={(event) => {
      event.preventDefault();
      submit();
    }}
    class="space-y-4"
  >
    <Input label="Folder name" bind:value={name} error={localError || error} autofocus />
    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" loading={busy}>
        {mode === 'create' ? 'Create folder' : 'Save name'}
      </Button>
    </div>
  </form>
</Dialog>
