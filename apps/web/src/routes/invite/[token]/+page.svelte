<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import GoogleMark from '$lib/components/ui/GoogleMark.svelte';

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
  <section aria-labelledby="invite-heading" class="w-full max-w-sm">
    <div class="flex items-center gap-3">
      <img src="/favicon.svg" alt="" width="48" height="48" class="size-12" />
      <span class="text-lg font-semibold tracking-tight">collab</span>
    </div>

    {#if data.valid}
      <h1 id="invite-heading" class="mt-8 text-2xl font-semibold">Join collab</h1>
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
          class="mt-4 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          That Google account doesn't match this invitation.
          {#if data.maskedEmail}Use {data.maskedEmail} instead.{/if}
        </p>
      {/if}
      <Button href={startHref ?? '#'} size="lg" class="mt-8 w-full">
        <GoogleMark />
        Continue with Google
      </Button>
    {:else}
      <h1 id="invite-heading" class="mt-8 text-2xl font-semibold">Invite unavailable</h1>
      <p role="alert" aria-live="assertive" class="mt-2 text-sm text-text-muted">
        This invitation is invalid or has expired. Ask an admin for a new one.
      </p>
      <Button href="/login" variant="secondary" class="mt-8 w-full">Go to sign in</Button>
    {/if}
  </section>
</main>
