<!--
  Avatar: image or initials with an optional presence dot and hidden label.
  Keyboard: not interactive.
  Usage: <Avatar name="Ada Lovelace" src={user.avatarUrl} presence="online" />
-->
<script lang="ts">
  import { cx } from '$lib/utils/classes';

  type Presence = 'online' | 'away' | 'offline';

  export interface AvatarProps {
    name: string;
    src?: string | null;
    size?: 20 | 24 | 28 | 36 | 40;
    presence?: Presence;
    class?: string;
  }

  let { name, src = null, size = 36, presence, class: className = '' }: AvatarProps = $props();

  const initials = $derived(
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join(''),
  );

  const sizes: Record<number, string> = {
    20: 'size-5 text-[10px]',
    24: 'size-6 text-xs',
    28: 'size-7 text-xs',
    36: 'size-9 text-sm',
    40: 'size-10 text-sm',
  };

  const presenceLabel: Record<Presence, string> = {
    online: 'Online',
    away: 'Away',
    offline: 'Offline',
  };

  const dotClass: Record<Presence, string> = {
    online: 'bg-success',
    away: 'border-text-subtle bg-transparent',
    offline: 'border-text-subtle bg-transparent',
  };
</script>

<span class={cx('relative inline-grid shrink-0', sizes[size], className)}>
  <span
    role="img"
    aria-label={name}
    class="grid size-full place-items-center overflow-hidden rounded-full bg-surface-active text-text-muted"
  >
    {#if src}
      <img {src} alt="" class="size-full object-cover" />
    {:else}
      <span aria-hidden="true">{initials || '?'}</span>
    {/if}
  </span>
  {#if presence}
    <span
      aria-hidden="true"
      class={cx(
        'absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-bg',
        dotClass[presence],
      )}
    ></span>
    <span class="sr-only">{presenceLabel[presence]}</span>
  {/if}
</span>
