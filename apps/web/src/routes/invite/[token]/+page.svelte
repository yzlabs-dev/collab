<script lang="ts">
  interface InviteData {
    token: string;
    valid: boolean;
    maskedEmail: string | null;
    invitedByName: string | null;
    error: string | null;
  }

  let { data }: { data: InviteData } = $props();

  const startHref = $derived(
    data.valid ? `/api/v1/auth/google/start?invite=${encodeURIComponent(data.token)}` : null,
  );
  const mismatch = $derived(data.error === 'email_mismatch');
</script>

<svelte:head>
  <title>Join collab</title>
</svelte:head>

<main id="main-content" class="grid min-h-dvh place-items-center bg-bg px-4 py-10">
  <section
    aria-labelledby="invite-heading"
    class="w-full max-w-md rounded-lg border border-border bg-surface p-6"
  >
    <span
      class="mb-4 grid size-10 place-items-center rounded-md bg-accent text-lg font-semibold text-accent-text"
      aria-hidden="true"
    >
      c
    </span>

    {#if data.valid}
      <h1 id="invite-heading" class="text-2xl font-semibold">Join collab</h1>
      <p class="mt-2 text-sm text-text-muted">
        {data.invitedByName ? `${data.invitedByName} invited you.` : 'You have been invited.'}
      </p>
      {#if data.maskedEmail}
        <p class="mt-1 text-sm text-text-muted">
          Sign in with <strong class="font-medium text-text">{data.maskedEmail}</strong>.
        </p>
      {/if}

      {#if mismatch}
        <p
          role="alert"
          aria-live="assertive"
          class="mt-4 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm"
        >
          That Google account doesn't match this invitation.
          {#if data.maskedEmail}Use {data.maskedEmail} instead.{/if}
        </p>
      {/if}
      <a
        href={startHref ?? '#'}
        class="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-md bg-accent px-4 text-sm font-medium text-accent-text hover:bg-accent-hover"
      >
        Continue with Google
      </a>
    {:else}
      <h1 id="invite-heading" class="text-2xl font-semibold">Invite unavailable</h1>
      <p role="alert" aria-live="assertive" class="mt-2 text-sm text-text-muted">
        This invitation is invalid or has expired. Ask an admin for a new one.
      </p>
      <a
        href="/login"
        class="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-surface-raised"
      >
        Go to sign in
      </a>
    {/if}
  </section>
</main>
