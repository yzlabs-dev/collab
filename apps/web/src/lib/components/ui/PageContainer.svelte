<!--
  PageContainer: standard page gutter and max width. Bleed pages skip it.
  Sizes: sm (reading), md (forms), lg (default app width), full (boards).
  Usage: <PageContainer size="md">…</PageContainer>
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';
  import type { Snippet } from 'svelte';

  export type PageSize = 'sm' | 'md' | 'lg' | 'full';

  export interface PageContainerProps {
    size?: PageSize;
    class?: string;
    children?: Snippet;
  }

  let { size = 'lg', class: className = '', children }: PageContainerProps = $props();

  const widths: Record<PageSize, string> = {
    sm: 'max-w-[46rem]',
    md: 'max-w-2xl',
    lg: 'max-w-5xl',
    full: 'max-w-none',
  };
</script>

<div class={cx('mx-auto w-full px-4 py-4 lg:px-8 lg:py-6', widths[size], className)}>
  {@render children?.()}
</div>
