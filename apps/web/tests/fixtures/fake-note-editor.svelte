<!-- Test-only stand-in for the lazily loaded Tiptap editor. -->
<script lang="ts">
  import type { NoteEditorProps } from '$lib/features/notes/editor/loader';

  let { bodyMd, readOnly = false, reloadToken = 0, onchange }: NoteEditorProps = $props();

  let value = $state('');
  let appliedToken = 0;
  let initialised = false;

  $effect(() => {
    if (!initialised) {
      initialised = true;
      value = bodyMd;
      return;
    }
    if (reloadToken !== appliedToken) {
      appliedToken = reloadToken;
      value = bodyMd;
    }
  });
</script>

<textarea
  aria-label="Note body"
  class="min-h-40 w-full"
  readonly={readOnly}
  {value}
  oninput={(event) => {
    value = event.currentTarget.value;
    onchange(value);
  }}></textarea>
