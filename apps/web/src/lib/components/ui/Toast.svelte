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
    info: 'border-info text-text',
    success: 'border-success text-text',
    error: 'border-danger text-text',
  };
</script>

<div
  role="status"
  aria-live="polite"
  aria-atomic="true"
  class={cx(
    message ? 'rounded-md border bg-surface-raised px-3 py-2 text-sm' : 'sr-only',
    message ? tones[tone] : '',
    className,
  )}
>
  {message}
</div>
