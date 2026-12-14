<!--
  Separator: decorative divider between regions or menu items.
  Keyboard: not interactive.
  Usage: <Separator /> or <Separator orientation="vertical" />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';

  export interface SeparatorProps {
    orientation?: 'horizontal' | 'vertical';
    class?: string;
  }

  let { orientation = 'horizontal', class: className = '' }: SeparatorProps = $props();
</script>

<div
  role="separator"
  aria-orientation={orientation}
  class={cx(
    'shrink-0 bg-line',
    orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px',
    className,
  )}
></div>
