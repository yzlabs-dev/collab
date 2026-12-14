<script lang="ts">
  import { apiFetch } from '$lib/api/request';
  import type { SessionDto } from '@collab/shared';
  import { normalizeApiError } from '$lib/api/errors';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { onMount } from 'svelte';

  const HEADERS = { 'x-requested-with': 'collab' } as const;

  let sessions = $state<SessionDto[] | null>(null);
  let error = $state<string | null>(null);
  let status = $state<string | null>(null);
  let busy = $state<string | null>(null);
  let confirmOpen = $state(false);

  async function load(): Promise<void> {
    error = null;
    try {
      const response = await apiFetch('/api/v1/me/sessions', {
        headers: HEADERS,
        credentials: 'same-origin',
      });
      if (!response.ok) {
        const body = await normalizeApiError(response);
        throw new Error(body.error.message);
      }
      sessions = (await response.json()) as SessionDto[];
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'Could not load your devices.';
    }
  }

  async function revoke(id: string): Promise<void> {
    busy = id;
    status = null;
    error = null;
    try {
      const response = await apiFetch(`/api/v1/me/sessions/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: HEADERS,
        credentials: 'same-origin',
      });
      if (!response.ok && response.status !== 404) {
        const body = await normalizeApiError(response);
        throw new Error(body.error.message);
      }
      status = 'That device was signed out.';
      await load();
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'Could not sign that device out.';
    } finally {
      busy = null;
    }
  }

  async function revokeOthers(): Promise<void> {
    busy = 'others';
    status = null;
    error = null;
    try {
      const response = await apiFetch('/api/v1/me/sessions/revoke-others', {
        method: 'POST',
        headers: HEADERS,
        credentials: 'same-origin',
      });
      if (!response.ok) {
        const body = await normalizeApiError(response);
        throw new Error(body.error.message);
      }
      confirmOpen = false;
      status = 'All other devices were signed out.';
      await load();
    } catch (caught) {
      error = caught instanceof Error ? caught.message : 'Could not sign other devices out.';
    } finally {
      busy = null;
    }
  }

  function lastUsed(at: number): string {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(at),
    );
  }

  onMount(load);
</script>

<svelte:head>
  <title>Devices · collab</title>
</svelte:head>

<h1 class="text-2xl font-semibold">Devices</h1>
<p class="mt-2 text-sm text-text-muted">
  Sessions where your account is signed in. Sign out anything you don't recognise.
</p>

{#if status}
  <p role="status" aria-live="polite" class="mt-4 text-sm text-text-muted">{status}</p>
{/if}
{#if error}
  <p role="alert" class="mt-4 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
    {error}
  </p>
{/if}

<div class="mt-6">
  {#if sessions === null}
    <div class="space-y-2" role="status" aria-busy="true" aria-label="Loading devices">
      <Skeleton class="h-16 w-full" />
      <Skeleton class="h-16 w-full" />
    </div>
  {:else if sessions.length === 0}
    <EmptyState title="No active devices" description="Sign in again to start a session." />
  {:else}
    <ul class="list-none divide-y divide-line overflow-hidden rounded-xl bg-surface p-0">
      {#each sessions as item (item.id)}
        <li class="flex flex-wrap items-center gap-3 px-4 py-3">
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-2 text-sm font-medium">
              {item.deviceLabel}
              {#if item.current}
                <Badge tone="success">This device</Badge>
              {/if}
            </p>
            <p class="mt-1 text-xs text-text-muted">
              {item.country ?? 'Unknown location'} · Last used {lastUsed(item.lastUsedAt)}
            </p>
          </div>
          {#if item.current}
            <p class="text-xs text-text-muted">Use Sign out to end this session.</p>
          {:else}
            <Button variant="secondary" onclick={() => revoke(item.id)} loading={busy === item.id}>
              Sign out
            </Button>
          {/if}
        </li>
      {/each}
    </ul>

    <div class="mt-6">
      <Button variant="danger" onclick={() => (confirmOpen = true)}>
        Sign out everywhere else
      </Button>
    </div>
  {/if}
</div>

<Dialog
  bind:open={confirmOpen}
  title="Sign out everywhere else?"
  description="Every other device will need to sign in again. This device stays signed in."
>
  <div class="flex flex-wrap justify-end gap-3">
    <Button variant="secondary" onclick={() => (confirmOpen = false)}>Cancel</Button>
    <Button variant="danger" loading={busy === 'others'} onclick={revokeOthers}>
      Sign out other devices
    </Button>
  </div>
</Dialog>
