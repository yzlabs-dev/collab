<!--
  EphemeralResult: command feedback visible only to the invoker. Visually
  distinct (dashed accent border) and announced by the composer live region.
-->
<script lang="ts">
  export interface EphemeralResultProps {
    text: string;
    ondismiss: () => void;
  }

  let { text, ondismiss }: EphemeralResultProps = $props();
</script>

<div
  class="mb-2 rounded-md border border-dashed border-accent bg-surface-raised px-3 py-2"
  role="status"
  aria-live="polite"
  data-testid="ephemeral-command-result"
>
  <div class="flex items-start justify-between gap-2">
    <span class="text-xs font-medium text-accent-fg">Only you can see this</span>
    <button
      type="button"
      class="min-h-8 rounded-md px-2 text-xs text-text-muted hover:bg-surface hover:text-text"
      aria-label="Dismiss command result"
      onclick={ondismiss}
    >
      Dismiss
    </button>
  </div>
  <p class="mt-1 whitespace-pre-line text-sm text-text">{text}</p>
</div>
