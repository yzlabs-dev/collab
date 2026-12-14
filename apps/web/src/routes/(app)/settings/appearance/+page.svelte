<!--
  Appearance settings (U10): theme picker with live mini previews and accent
  presets. Both are device-local preferences; the store applies them instantly.
-->
<script lang="ts">
  import {
    ACCENTS,
    getAccent,
    getThemePreference,
    setAccent,
    setTheme,
    type AccentPreset,
    type ResolvedTheme,
    type ThemePreference,
  } from '$lib/stores/theme.svelte';

  const themeOptions: ReadonlyArray<{
    value: ThemePreference;
    label: string;
    description: string;
  }> = [
    { value: 'dark', label: 'Dark', description: 'Always dark' },
    { value: 'light', label: 'Light', description: 'Always light' },
    { value: 'system', label: 'System', description: 'Follow your device' },
  ];

  let theme = $state<ThemePreference>(getThemePreference());
  let accent = $state<AccentPreset>(getAccent());

  function chooseTheme(next: ThemePreference): void {
    theme = next;
    setTheme(next);
  }

  function chooseAccent(next: AccentPreset): void {
    accent = next;
    setAccent(next);
  }

  function previewTheme(value: ThemePreference): ResolvedTheme {
    return value === 'light' ? 'light' : 'dark';
  }

  /** Arrow keys move the checked tile and focus it, like a native radio group. */
  function handleThemeKeydown(event: KeyboardEvent): void {
    const index = themeOptions.findIndex((option) => option.value === theme);
    const next = nextIndex(event.key, index, themeOptions.length);
    if (next === null) return;
    event.preventDefault();
    chooseTheme(themeOptions[next]!.value);
    const radios = (event.currentTarget as HTMLElement).querySelectorAll<HTMLInputElement>(
      'input[type="radio"]',
    );
    radios[next]?.focus();
  }

  function handleAccentKeydown(event: KeyboardEvent): void {
    const index = ACCENTS.findIndex((option) => option.value === accent);
    const next = nextIndex(event.key, index, ACCENTS.length);
    if (next === null) return;
    event.preventDefault();
    chooseAccent(ACCENTS[next]!.value);
    const radios = (event.currentTarget as HTMLElement).querySelectorAll<HTMLInputElement>(
      'input[type="radio"]',
    );
    radios[next]?.focus();
  }

  function nextIndex(key: string, current: number, length: number): number | null {
    if (key === 'ArrowRight' || key === 'ArrowDown') return (current + 1) % length;
    if (key === 'ArrowLeft' || key === 'ArrowUp') return (current - 1 + length) % length;
    if (key === 'Home') return 0;
    if (key === 'End') return length - 1;
    return null;
  }
</script>

{#snippet mini(themeName: ResolvedTheme)}
  <div data-theme={themeName} class="flex h-full w-full gap-1.5 bg-bg p-2" aria-hidden="true">
    <div class="flex w-1/4 flex-col gap-1 rounded-sm bg-surface p-1.5">
      <div class="h-1 w-3/4 rounded-full bg-text-muted/50"></div>
      <div class="h-1 w-full rounded-full bg-line"></div>
      <div class="h-1 w-5/6 rounded-full bg-line"></div>
    </div>
    <div class="flex flex-1 flex-col gap-1 rounded-sm bg-surface p-1.5">
      <div class="h-1 w-2/3 rounded-full bg-text-muted/60"></div>
      <div class="h-1 w-1/2 rounded-full bg-line"></div>
      <div class="h-1 w-3/5 rounded-full bg-line"></div>
      <div class="mt-auto h-2.5 w-9 rounded-sm bg-accent"></div>
    </div>
  </div>
{/snippet}

<svelte:head>
  <title>Appearance · collab</title>
</svelte:head>

<h1 class="text-2xl font-semibold">Appearance</h1>
<p class="mt-2 text-sm text-text-muted">Saved on this device.</p>

<section class="mt-6" aria-labelledby="theme-label">
  <h2 id="theme-label" class="text-sm font-medium text-text-muted">Theme</h2>
  <div
    role="radiogroup"
    aria-labelledby="theme-label"
    tabindex="-1"
    class="mt-3 grid grid-cols-3 gap-3"
    data-testid="theme-choices"
    onkeydown={handleThemeKeydown}
  >
    {#each themeOptions as option (option.value)}
      <label
        class="appearance-option cursor-pointer rounded-xl bg-surface p-2 ring-offset-2 ring-offset-bg {theme ===
        option.value
          ? 'ring-2 ring-accent'
          : 'ring-1 ring-line hover:bg-surface-hover'}"
      >
        <input
          type="radio"
          name="theme-choice"
          value={option.value}
          checked={theme === option.value}
          onchange={() => chooseTheme(option.value)}
          class="sr-only"
        />
        <span class="block h-20 overflow-hidden rounded-md bg-bg">
          {#if option.value === 'system'}
            <span class="relative block h-full w-full">
              <span class="absolute inset-0">{@render mini('dark')}</span>
              <span class="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">
                {@render mini('light')}
              </span>
            </span>
          {:else}
            {@render mini(previewTheme(option.value))}
          {/if}
        </span>
        <span class="mt-2 block text-center">
          <span class="block text-sm font-medium text-text">{option.label}</span>
          <span class="block text-xs text-text-muted">{option.description}</span>
        </span>
      </label>
    {/each}
  </div>
</section>

<section class="mt-8" aria-labelledby="accent-label">
  <h2 id="accent-label" class="text-sm font-medium text-text-muted">Accent</h2>
  <div
    role="radiogroup"
    aria-labelledby="accent-label"
    tabindex="-1"
    class="mt-3 flex flex-wrap gap-3"
    data-testid="accent-choices"
    onkeydown={handleAccentKeydown}
  >
    {#each ACCENTS as option (option.value)}
      <label
        class="appearance-option flex cursor-pointer flex-col items-center gap-1.5 rounded-lg p-1"
      >
        <input
          type="radio"
          name="accent-choice"
          value={option.value}
          checked={accent === option.value}
          onchange={() => chooseAccent(option.value)}
          class="sr-only"
        />
        <span
          data-accent={option.value}
          data-theme={previewTheme(theme)}
          class="flex size-9 items-center justify-center rounded-full bg-accent ring-offset-2 ring-offset-bg {accent ===
          option.value
            ? 'ring-2 ring-text'
            : 'ring-1 ring-line'}"
        >
          {#if accent === option.value}
            <span aria-hidden="true" class="text-sm font-semibold text-accent-text">✓</span>
          {/if}
        </span>
        <span class="text-xs text-text-muted">{option.label}</span>
      </label>
    {/each}
  </div>
  <p class="mt-3 text-xs text-text-muted">
    Accents only change the hue of primary actions, links and selection.
  </p>
</section>

<style>
  .appearance-option:has(input:focus-visible) {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
</style>
