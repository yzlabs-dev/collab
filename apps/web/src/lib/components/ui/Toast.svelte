<!--
  Toast: always-mounted live region. Announcements never steal focus.
  Keyboard: none required; screen readers announce polite updates.
  Usage: <Toast message="Saved" tone="success" />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';

  type Tone = 'info' | 'success' | 'error';

  export interface ToastProps {
    message: string;
    tone?: Tone;
    class?: string;
  }

  let { message, tone = 'info', class: className = '' }: ToastProps = $props();

  const tones: Record<Tone, string> = {
    info: 'text-text',
    success: 'text-success',
    error: 'text-danger',
  };
</script>

<div
  role="status"
  aria-live="polite"
  aria-atomic="true"
  class={cx(
    message
      ? 'rounded-lg border border-line bg-surface-raised px-3 py-2 text-sm shadow-md'
      : 'sr-only',
    message ? tones[tone] : '',
    className,
  )}
>
  {message}
</div>
