<!--
  Spinner: 16px indeterminate progress. The caller owns the accessible status.
  Keyboard: not interactive.
  Usage: <Spinner label="Saving" />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';

  export interface SpinnerProps {
    label?: string;
    class?: string;
  }

  let { label, class: className = '' }: SpinnerProps = $props();
</script>

<span
  role={label ? 'status' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
  class={cx(
    'inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent',
    className,
  )}
></span>
