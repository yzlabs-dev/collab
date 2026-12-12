<!--
  Badge: small status label. Text always accompanies colour.
  Keyboard: not interactive.
  Usage: <Badge tone="success">Done</Badge>
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import type { Snippet } from 'svelte';

  type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

  export interface BadgeProps {
    tone?: Tone;
    class?: string;
    children?: Snippet;
  }

  let { tone = 'neutral', class: className = '', children }: BadgeProps = $props();

  const tones: Record<Tone, string> = {
    neutral: 'border-border text-text-muted',
    success: 'border-success text-success',
    warning: 'border-warning text-warning',
    danger: 'border-danger text-danger',
    info: 'border-info text-info',
  };
</script>

<span
  class={cx(
    'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium',
    tones[tone],
    className,
  )}
>
  {@render children?.()}
</span>
