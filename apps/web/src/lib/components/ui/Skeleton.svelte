<!--
  Skeleton: loading placeholder announced as busy by its container, hidden from AT itself.
  Keyboard: not interactive.
  Usage: <Skeleton class="h-4 w-32" />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';

  export interface SkeletonProps {
    class?: string;
  }

  let { class: className = '' }: SkeletonProps = $props();
</script>

<div aria-hidden="true" class={cx('animate-pulse rounded-md bg-surface-active', className)}></div>
