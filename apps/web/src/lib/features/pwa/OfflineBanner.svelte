<!--
  Shared offline banner for the app shell and the chat workspace.
  role=status announces the change without stealing focus.
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';

  export interface OfflineBannerProps {
    message?: string;
    class?: string;
  }

  let {
    message = "You are offline. Changes can't be saved and messages will send when the connection returns.",
    class: className = '',
  }: OfflineBannerProps = $props();
</script>

<p
  role="status"
  aria-live="polite"
  class={cx(
    'rounded-md border border-warning bg-surface-raised px-3 py-2 text-sm text-text',
    className,
  )}
>
  {message}
</p>
