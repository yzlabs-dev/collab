<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import { connectivity } from '$lib/features/pwa/connectivity.svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { CloudOff, FileX2, TriangleAlert } from 'lucide-svelte';

  const offline = $derived(!connectivity.online);
  const heading = $derived(
    offline ? "You're offline" : page.status === 404 ? 'Page not found' : 'Something went wrong',
  );
  const message = $derived(
    offline
      ? 'Reconnect to the internet and try again. Nothing you had open was changed.'
      : page.status === 404
        ? 'That page does not exist. Check the address or head back home.'
        : (page.error?.message ?? 'An unexpected error occurred.'),
  );
  const Icon = $derived(offline ? CloudOff : page.status === 404 ? FileX2 : TriangleAlert);
</script>

<svelte:head>
  <title>{heading} · collab</title>
</svelte:head>

<div class="grid min-h-[60vh] place-items-center px-6 py-12 text-center">
  <div class="max-w-sm">
    <div
      class="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-surface text-text-muted"
    >
      <Icon size={24} aria-hidden="true" />
    </div>
    <h1 class="text-2xl font-semibold">{heading}</h1>
    <p class="mt-2 text-sm text-text-muted">{message}</p>
    {#if page.status !== 404 && !offline}
      <p class="mt-1 text-xs text-text-subtle">Status {page.status}</p>
    {/if}
    <Button href={resolve('/')} class="mt-6">Go home</Button>
  </div>
</div>
