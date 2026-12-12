<!--
  Avatar: image or initials, exposed as a labelled image.
  Keyboard: not interactive.
  Usage: <Avatar name="Ada Lovelace" src={user.avatarUrl} />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';

  export interface AvatarProps {
    name: string;
    src?: string | null;
    class?: string;
  }

  let { name, src = null, class: className = '' }: AvatarProps = $props();

  const initials = $derived(
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join(''),
  );
</script>

<span
  role="img"
  aria-label={name}
  class={cx(
    'inline-grid size-9 place-items-center overflow-hidden rounded-full border border-border bg-surface-raised text-sm font-medium text-text',
    className,
  )}
>
  {#if src}
    <img {src} alt="" class="size-full object-cover" />
  {:else}
    <span aria-hidden="true">{initials || '?'}</span>
  {/if}
</span>
