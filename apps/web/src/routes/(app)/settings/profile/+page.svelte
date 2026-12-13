<script lang="ts">
  import { apiFetch } from '$lib/api/request';
  import { DEFAULT_TIMEZONE, type MeDto, type MeUserDto } from '@collab/shared';
  import { normalizeApiError } from '$lib/api/errors';
  import Button from '$lib/components/ui/Button.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import { session } from '$lib/stores/session.svelte';
  import { getThemePreference, setTheme, type ThemePreference } from '$lib/stores/theme.svelte';

  const fallbackZones = [
    'UTC',
    'Europe/Berlin',
    'Europe/London',
    'America/New_York',
    'America/Los_Angeles',
    'Asia/Tokyo',
    'Australia/Sydney',
  ];
  const timezones: string[] =
    typeof Intl.supportedValuesOf === 'function'
      ? Intl.supportedValuesOf('timeZone')
      : fallbackZones;

  let name = $state(session.user?.name ?? '');
  let timezone = $state(session.user?.timezone ?? DEFAULT_TIMEZONE);
  let theme = $state<ThemePreference>(getThemePreference());
  let saving = $state(false);
  let status = $state<string | null>(null);
  let error = $state<string | null>(null);

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    saving = true;
    status = null;
    error = null;
    try {
      const response = await apiFetch('/api/v1/me', {
        method: 'PATCH',
        headers: { 'x-requested-with': 'collab', 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ name, timezone }),
      });
      if (!response.ok) {
        const body = await normalizeApiError(response);
        throw new Error(body.error.message);
      }
      const body = (await response.json()) as MeDto;
      session.user = body.user as MeUserDto;
      name = body.user.name;
      timezone = body.user.timezone;
      status = 'Profile saved.';
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'Could not save your profile.';
    } finally {
      saving = false;
    }
  }

  function chooseTheme(next: ThemePreference): void {
    theme = next;
    setTheme(next);
  }
</script>

<svelte:head>
  <title>Profile · collab</title>
</svelte:head>

<h1 class="text-2xl font-semibold">Profile</h1>
<p class="mt-2 text-sm text-text-muted">Your name and timezone appear on everything you create.</p>

<form class="mt-6 max-w-lg space-y-5" onsubmit={save}>
  <div>
    <label for="profile-name" class="block text-sm font-medium">Name</label>
    <Input id="profile-name" bind:value={name} required maxlength={100} class="mt-1" />
  </div>

  <div>
    <label for="profile-timezone" class="block text-sm font-medium">Timezone</label>
    <input
      id="profile-timezone"
      list="timezone-options"
      bind:value={timezone}
      autocomplete="off"
      class="mt-1 min-h-11 w-full rounded-md border border-border bg-surface px-3 text-sm text-text"
    />
    <datalist id="timezone-options">
      {#each timezones as zone (zone)}
        <option value={zone}></option>
      {/each}
    </datalist>
    <p class="mt-1 text-xs text-text-muted">Search an IANA zone, for example Europe/Berlin.</p>
  </div>

  <fieldset>
    <legend class="text-sm font-medium">Theme</legend>
    <div class="mt-2 flex flex-wrap gap-4">
      {#each [['dark', 'Dark'], ['light', 'Light'], ['system', 'System']] as [value, label] (value)}
        <label class="inline-flex min-h-11 items-center gap-2 text-sm">
          <input
            type="radio"
            name="theme"
            {value}
            checked={theme === value}
            onchange={() => chooseTheme(value as ThemePreference)}
          />
          {label}
        </label>
      {/each}
    </div>
  </fieldset>

  <div class="flex items-center gap-3">
    <Button type="submit" loading={saving}>Save</Button>
    <p role="status" aria-live="polite" class="text-sm text-text-muted">{status ?? ''}</p>
  </div>
  {#if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
  {/if}
</form>
