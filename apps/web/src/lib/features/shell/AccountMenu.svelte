<!--
  AccountMenu: avatar-only top-bar menu. Holds the profile links, the theme
  preference and sign out; nothing personal is repeated in the shell.
  Keyboard: Enter/Space opens, arrows move, Esc closes.
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import type { MeUserDto } from '@collab/shared';
  import { DropdownMenu as Menu } from 'bits-ui';
  import {
    Bell,
    LogOut,
    MessageSquare,
    Monitor,
    Moon,
    Smartphone,
    Sun,
    UserRound,
  } from 'lucide-svelte';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import { install } from '$lib/features/pwa/install.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { getThemePreference, setTheme, type ThemePreference } from '$lib/stores/theme.svelte';
  import { onMount } from 'svelte';

  export interface AccountMenuProps {
    user: MeUserDto;
  }

  let { user }: AccountMenuProps = $props();

  let preference = $state<ThemePreference>('dark');
  const initials = $derived(
    user.name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join(''),
  );

  onMount(() => {
    preference = getThemePreference();
  });

  const themeOptions: ReadonlyArray<{
    value: ThemePreference;
    label: string;
    icon: typeof Moon;
  }> = [
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'system', label: 'System', icon: Monitor },
  ];

  async function signOut(): Promise<void> {
    await session.logout();
    await goto(resolve('/login'));
  }
</script>

<Menu.Root>
  <Menu.Trigger
    class="grid size-8 place-items-center rounded-full text-text-muted hover:bg-surface-hover hover:text-text coarse:size-10"
  >
    <span class="sr-only">{initials || '?'} account menu</span>
    <span aria-hidden="true"><Avatar name={user.name} src={user.avatarUrl} size={28} /></span>
  </Menu.Trigger>
  <Menu.Portal>
    <Menu.Content class="z-50 w-60 rounded-lg border border-line bg-surface-raised p-1 shadow-md">
      <div class="px-2.5 py-2">
        <p class="truncate text-sm font-semibold text-text">{user.name}</p>
        <p class="truncate text-xs text-text-muted">{user.email}</p>
      </div>
      <Menu.Separator class="my-1 h-px bg-line" />

      <Menu.Item
        class="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm text-text data-[highlighted]:bg-surface-hover"
        onSelect={() => void goto(resolve('/settings/profile'))}
      >
        <UserRound size={16} aria-hidden="true" class="text-text-muted" />
        Profile
      </Menu.Item>
      <Menu.Item
        class="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm text-text data-[highlighted]:bg-surface-hover"
        onSelect={() => void goto(resolve('/settings/devices'))}
      >
        <Smartphone size={16} aria-hidden="true" class="text-text-muted" />
        Devices
      </Menu.Item>
      <Menu.Item
        class="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm text-text data-[highlighted]:bg-surface-hover"
        onSelect={() => void goto(resolve('/settings/notifications'))}
      >
        <Bell size={16} aria-hidden="true" class="text-text-muted" />
        Notifications
      </Menu.Item>
      <Menu.Item
        class="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm text-text data-[highlighted]:bg-surface-hover"
        onSelect={() => void goto(resolve('/settings/chat'))}
      >
        <MessageSquare size={16} aria-hidden="true" class="text-text-muted" />
        Chat settings
      </Menu.Item>

      <Menu.Separator class="my-1 h-px bg-line" />
      <Menu.RadioGroup
        bind:value={preference}
        onValueChange={(value) => setTheme(value as ThemePreference)}
      >
        <Menu.GroupHeading
          class="px-2.5 py-1 text-xs font-medium uppercase tracking-wide text-text-muted"
        >
          Theme
        </Menu.GroupHeading>
        {#each themeOptions as option (option.value)}
          <Menu.RadioItem
            value={option.value}
            class="relative flex h-8 cursor-pointer items-center gap-2 rounded-md pl-8 pr-2.5 text-sm text-text data-[highlighted]:bg-surface-hover data-[state=checked]:font-medium"
          >
            {#snippet children({ checked })}
              <span
                aria-hidden="true"
                class="absolute left-2.5 text-accent-fg"
                class:opacity-0={!checked}
                class:opacity-100={checked}
              >
                ✓
              </span>
              <option.icon size={16} aria-hidden="true" class="text-text-muted" />
              {option.label}
            {/snippet}
          </Menu.RadioItem>
        {/each}
      </Menu.RadioGroup>

      {#if install.canPrompt && !install.installed}
        <Menu.Separator class="my-1 h-px bg-line" />
        <Menu.Item
          class="flex h-8 cursor-pointer items-center rounded-md px-2.5 text-sm text-text data-[highlighted]:bg-surface-hover"
          onSelect={() => void install.prompt()}
        >
          Install app
        </Menu.Item>
      {/if}

      <Menu.Separator class="my-1 h-px bg-line" />
      <Menu.Item
        class="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm text-text data-[highlighted]:bg-surface-hover"
        onSelect={() => void signOut()}
      >
        <LogOut size={16} aria-hidden="true" class="text-text-muted" />
        Sign out
      </Menu.Item>
    </Menu.Content>
  </Menu.Portal>
</Menu.Root>
