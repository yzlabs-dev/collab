<script lang="ts">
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
  <section
    aria-labelledby="login-heading"
    class="w-full max-w-md rounded-lg border border-border bg-surface p-6"
  >
    <span
      class="mb-4 grid size-10 place-items-center rounded-md bg-accent text-lg font-semibold text-accent-text"
      aria-hidden="true"
    >
      c
    </span>
    <h1 id="login-heading" class="text-2xl font-semibold">Sign in to collab</h1>
    <p class="mt-2 text-sm text-text-muted">
      collab is invite-only. Use the Google account your invite was sent to.
    </p>

    {#if message}
      <p
        role="alert"
        aria-live="assertive"
        class="mt-4 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-text"
      >
        {message}
      </p>
    {/if}
    <a
      href={startHref}
      class="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-md bg-accent px-4 text-sm font-medium text-accent-text hover:bg-accent-hover"
    >
      Continue with Google
    </a>

    <p class="mt-4 text-xs text-text-muted">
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
