<!--
  ProgressBar: native <progress> with a visible percent and text alternative.
  Keyboard: not interactive; screen readers announce the value.
  Usage: <ProgressBar value={42} label="Project progress" />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';

  export interface ProgressBarProps {
    value: number;
    label: string;
    class?: string;
  }

  let { value, label, class: className = '' }: ProgressBarProps = $props();
  const id = $props.id();
  const percent = $derived(Math.max(0, Math.min(100, Math.round(value))));
</script>

<div class={cx('flex flex-col gap-1', className)}>
  <div class="flex items-baseline justify-between gap-2 text-xs text-text-muted">
    <span id={`progress-label-${id}`}>{label}</span>
    <span aria-hidden="true">{percent}%</span>
  </div>
  <progress value={percent} max="100" aria-labelledby={`progress-label-${id}`} class="progress-bar"
  ></progress>
</div>

<style>
  .progress-bar {
    appearance: none;
    border: 0 solid;
    overflow: clip;
    inline-size: 100%;
    block-size: 0.5rem;
    border-radius: 999px;
    background: var(--progress-track);
  }

  .progress-bar::-webkit-progress-bar {
    background: transparent;
  }

  .progress-bar::-webkit-progress-value {
    background: var(--progress-fill);
    border-radius: 999px;
    transition: inline-size 0.3s;
  }

  .progress-bar::-moz-progress-bar {
    background: var(--progress-fill);
    border-radius: 999px;
    transition: inline-size 0.3s;
  }

  @media (prefers-reduced-motion: reduce) {
    .progress-bar::-webkit-progress-value,
    .progress-bar::-moz-progress-bar {
      transition: none;
    }
  }
</style>
