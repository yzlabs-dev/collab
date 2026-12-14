<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import GoogleMark from '$lib/components/ui/GoogleMark.svelte';

  interface LoginData {
    error?: string | null;
    next?: string | null;
  }

  let { data }: { data: LoginData } = $props();

  const messages: Record<string, string> = {
    no_access: "This account doesn't have access. Ask an admin for an invite.",
    invite_invalid: 'That invite is invalid or expired. Ask an admin for a new one.',
    email_mismatch: "That Google account doesn't match the invited email address.",
    oauth_failed: 'Sign-in could not be completed. Please try again.',
  };

  const message = $derived(
    data.error ? (messages[data.error] ?? 'Sign-in failed. Please try again.') : null,
  );
  const startHref = $derived(
    data.next
      ? `/api/v1/auth/google/start?next=${encodeURIComponent(data.next)}`
      : '/api/v1/auth/google/start',
  );
</script>

<svelte:head>
  <title>Sign in · collab</title>
</svelte:head>

<main id="main-content" class="grid min-h-dvh place-items-center bg-bg px-4 py-10">
  <section aria-labelledby="login-heading" class="w-full max-w-sm">
    <div class="flex items-center gap-3">
      <img src="/favicon.svg" alt="" width="48" height="48" class="size-12" />
      <span class="text-lg font-semibold tracking-tight">collab</span>
    </div>
    <h1 id="login-heading" class="mt-8 text-2xl font-semibold">Sign in to collab</h1>
    <p class="mt-2 text-sm text-text-muted">
      collab is invite-only. Use the Google account your invite was sent to.
    </p>

    {#if message}
      <p
        role="alert"
        aria-live="assertive"
        class="mt-4 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger"
      >
        {message}
      </p>
    {/if}
    <Button href={startHref} size="lg" class="mt-8 w-full">
      <GoogleMark />
      Continue with Google
    </Button>

    <p class="mt-6 text-xs text-text-muted">
      No password needed. Your session stays on this device until you sign out.
    </p>
    <p class="mt-2 text-xs text-text-muted">
      <!--
        Static HTML served by the assets layer, not a SvelteKit route; a full
        reload is required or the client router would 404.
      -->
      <a href="/privacy" data-sveltekit-reload class="underline underline-offset-2 hover:text-text">
        Privacy policy
      </a>
    </p>
  </section>
</main>
