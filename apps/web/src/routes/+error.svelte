<script lang="ts">
  import { connectivity } from '$lib/features/pwa/connectivity.svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';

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
</script>

<svelte:head>
  <title>{heading} · collab</title>
</svelte:head>

<h1 class="text-2xl font-semibold">{heading}</h1>
<p class="mt-2 text-text-muted">{message}</p>
{#if page.status !== 404 && !offline}
  <p class="mt-1 text-sm text-text-muted">Status {page.status}</p>
{/if}
<a
  href={resolve('/')}
  class="mt-6 inline-flex min-h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-accent-text hover:bg-accent-hover"
>
  Go home
</a>
