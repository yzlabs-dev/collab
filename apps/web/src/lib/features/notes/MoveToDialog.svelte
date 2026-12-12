<!--
  MoveToDialog: keyboard-accessible alternative to dragging a folder or note.
  Keyboard: native radio group, arrows move, Enter submits the form.
  Usage: <MoveToDialog bind:open options={destinations} onconfirm={move} />
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';

  export interface MoveDestination {
    id: string | null;
    label: string;
    depth: number;
  }

  export interface MoveToDialogProps {
    open?: boolean;
    title: string;
    description?: string;
    options: MoveDestination[];
    currentId: string | null;
    busy?: boolean;
    error?: string;
    onconfirm: (destinationId: string | null) => void;
  }

  let {
    open = $bindable(false),
    title,
    description,
    options,
    currentId,
    busy = false,
    error = '',
    onconfirm,
  }: MoveToDialogProps = $props();

  const groupName = $props.id();
  let selected = $state<string | null>(null);
  let localError = $state('');

  $effect(() => {
    if (open) {
      selected = currentId;
      localError = '';
    }
  });

  function submit(): void {
    if (busy) return;
    if (selected === currentId) {
      localError = 'Choose a different folder.';
      return;
    }
    localError = '';
    onconfirm(selected);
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
    <fieldset class="space-y-1">
      <legend class="mb-2 text-sm font-medium">Destination</legend>
      {#each options as option (option.id ?? 'root')}
        <label
          class="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-surface"
        >
          <input
            type="radio"
            name={groupName}
            value={option.id ?? ''}
            checked={selected === option.id}
            onchange={() => (selected = option.id)}
          />
          <span>{'— '.repeat(option.depth)}{option.label}</span>
        </label>
      {/each}
    </fieldset>

    {#if localError || error}
      <p role="alert" class="text-sm text-danger">{localError || error}</p>
    {/if}

    <div class="flex justify-end gap-2">
      <Button variant="secondary" onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" loading={busy}>Move</Button>
    </div>
  </form>
</Dialog>
