<script lang="ts">
  import { apiFetch } from '$lib/api/request';
  import type { InviteDto, InviteStatus } from '@collab/shared';
  import { onMount } from 'svelte';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import { normalizeApiError } from '$lib/api/errors';

  interface EmailLogItem {
    id: string;
    toEmail: string;
    template: string;
    status: string;
    createdAt: number;
    error: string | null;
  }

  const statusTone: Record<InviteStatus, 'neutral' | 'success' | 'warning' | 'danger' | 'info'> = {
    open: 'info',
    accepted: 'success',
    expired: 'warning',
    revoked: 'danger',
  };

  const emailTone: Record<string, 'neutral' | 'success' | 'warning' | 'danger'> = {
    sent: 'success',
    queued: 'warning',
    failed: 'danger',
  };

  let invites = $state<InviteDto[]>([]);
  let emailLog = $state<EmailLogItem[]>([]);
  let loading = $state(true);
  let loadError = $state('');
  let email = $state('');
  let submitting = $state(false);
  let formError = $state('');
  let toast = $state('');
  let toastTone = $state<'info' | 'success' | 'error'>('info');
  let pendingRevoke = $state<InviteDto | null>(null);
  let revokeOpen = $state(false);
  let busyId = $state('');

  onMount(() => {
    void load();
  });

  async function load(): Promise<void> {
    loading = true;
    loadError = '';
    try {
      const [inviteResponse, logResponse] = await Promise.all([
        apiFetch('/api/v1/admin/invites'),
        apiFetch('/api/v1/admin/email-log'),
      ]);
      if (!inviteResponse.ok) {
        throw new Error((await normalizeApiError(inviteResponse)).error.message);
      }
      invites = (await inviteResponse.json()) as InviteDto[];
      if (logResponse.ok) {
        emailLog = ((await logResponse.json()) as { items: EmailLogItem[] }).items;
      }
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Could not load invites.';
    } finally {
      loading = false;
    }
  }

  function latestEmail(inviteEmail: string): EmailLogItem | undefined {
    return emailLog.find((item) => item.toEmail === inviteEmail.toLowerCase());
  }

  async function createInvite(): Promise<void> {
    submitting = true;
    formError = '';
    try {
      const response = await apiFetch('/api/v1/admin/invites', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!response.ok) {
        const error = await normalizeApiError(response);
        formError = error.error.message;
        toast = formError;
        toastTone = 'error';
        return;
      }
      const invite = (await response.json()) as InviteDto;
      invites = [invite, ...invites];
      email = '';
      toast = `Invite sent to ${invite.email}.`;
      toastTone = 'success';
      await waitForDeliverySettled(invite.email);
    } catch {
      formError = 'The invite could not be sent. Try again.';
      toast = formError;
      toastTone = 'error';
    } finally {
      submitting = false;
    }
  }

  async function refreshEmailLog(): Promise<void> {
    const response = await apiFetch('/api/v1/admin/email-log');
    if (response.ok) {
      emailLog = ((await response.json()) as { items: EmailLogItem[] }).items;
    }
  }

  /**
   * The queue consumer updates email_log after the API responds, so poll a few
   * times instead of showing "queued" forever.
   */
  async function waitForDeliverySettled(targetEmail: string): Promise<void> {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await refreshEmailLog();
      const latest = latestEmail(targetEmail);
      if (latest && latest.status !== 'queued') {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  async function resend(invite: InviteDto): Promise<void> {
    busyId = invite.id;
    try {
      const response = await apiFetch(`/api/v1/admin/invites/${invite.id}/resend`, {
        method: 'POST',
      });
      if (!response.ok) {
        const error = await normalizeApiError(response);
        toast = error.error.message;
        toastTone = 'error';
        return;
      }
      toast = `Invite re-sent to ${invite.email}. The previous link no longer works.`;
      toastTone = 'success';
      await load();
      await waitForDeliverySettled(invite.email);
    } catch {
      toast = 'The invite could not be re-sent. Try again.';
      toastTone = 'error';
    } finally {
      busyId = '';
    }
  }

  function askRevoke(invite: InviteDto): void {
    pendingRevoke = invite;
    revokeOpen = true;
  }

  async function confirmRevoke(): Promise<void> {
    if (!pendingRevoke) return;
    busyId = pendingRevoke.id;
    try {
      const response = await apiFetch(`/api/v1/admin/invites/${pendingRevoke.id}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        const error = await normalizeApiError(response);
        toast = error.error.message;
        toastTone = 'error';
        return;
      }
      toast = `Invite for ${pendingRevoke.email} revoked.`;
      toastTone = 'success';
      revokeOpen = false;
      pendingRevoke = null;
      await load();
    } catch {
      toast = 'The invite could not be revoked. Try again.';
      toastTone = 'error';
    } finally {
      busyId = '';
    }
  }

  function formatDate(value: number | null): string {
    return value === null ? '—' : new Date(value).toLocaleDateString();
  }
</script>

<svelte:head>
  <title>Invites · collab</title>
</svelte:head>

<div class="space-y-6">
  <header>
    <h1 class="text-2xl font-semibold">Invites</h1>
    <p class="mt-1 text-sm text-text-muted">Invite people by email. Links are never shown.</p>
  </header>

  <Toast message={toast} tone={toastTone} />

  <form
    class="flex flex-wrap items-end gap-3 rounded-xl bg-surface p-4"
    onsubmit={(event) => {
      event.preventDefault();
      void createInvite();
    }}
  >
    <div class="min-w-64 flex-1">
      <Input
        id="invite-email"
        label="Email address"
        type="email"
        bind:value={email}
        required
        autocomplete="email"
        error={formError || undefined}
      />
    </div>
    <Button type="submit" disabled={submitting || email.trim() === ''}>
      {submitting ? 'Sending…' : 'Send invite'}
    </Button>
  </form>

  {#if loading}
    <div role="status" aria-busy="true" aria-label="Loading invites" class="space-y-2">
      <Skeleton class="h-10 w-full" />
      <Skeleton class="h-10 w-full" />
    </div>
  {:else if loadError}
    <div role="alert" class="space-y-3">
      <p class="text-sm text-text">{loadError}</p>
      <Button onclick={() => void load()}>Try again</Button>
    </div>
  {:else if invites.length === 0}
    <EmptyState title="No invites yet" description="Send the first invite with the form above." />
  {:else}
    <div class="overflow-x-auto rounded-xl bg-surface">
      <table class="w-full text-left text-sm">
        <caption class="sr-only">Invites with status and latest email delivery</caption>
        <thead class="text-xs uppercase tracking-wide text-text-muted">
          <tr>
            <th scope="col" class="px-3 py-2 font-medium">Email</th>
            <th scope="col" class="px-3 py-2 font-medium">Status</th>
            <th scope="col" class="px-3 py-2 font-medium">Sent</th>
            <th scope="col" class="px-3 py-2 font-medium">Last email</th>
            <th scope="col" class="px-3 py-2 font-medium">Expires</th>
            <th scope="col" class="px-3 py-2 font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each invites as invite (invite.id)}
            {@const delivery = latestEmail(invite.email)}
            <tr class="border-t border-line align-middle hover:bg-surface-hover">
              <td class="px-3 py-2">{invite.email}</td>
              <td class="px-3 py-2">
                <Badge tone={statusTone[invite.status]}>{invite.status}</Badge>
              </td>
              <td class="px-3 py-2 text-text-muted">
                {invite.sendCount}×
                {#if invite.lastSentAt}
                  · last {formatDate(invite.lastSentAt)}
                {/if}
              </td>
              <td class="px-3 py-2">
                {#if delivery}
                  <Badge tone={emailTone[delivery.status] ?? 'neutral'}>{delivery.status}</Badge>
                {:else}
                  <span class="text-text-muted">—</span>
                {/if}
              </td>
              <td class="px-3 py-2 text-text-muted">{formatDate(invite.expiresAt)}</td>
              <td class="px-3 py-2">
                {#if invite.status === 'open'}
                  <div class="flex flex-wrap gap-2">
                    <Button
                      variant="ghost"
                      disabled={busyId === invite.id}
                      onclick={() => void resend(invite)}
                      aria-label={`Resend invite for ${invite.email}`}
                    >
                      Resend
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={busyId === invite.id}
                      onclick={() => askRevoke(invite)}
                      aria-label={`Revoke invite for ${invite.email}`}
                    >
                      Revoke
                    </Button>
                  </div>
                {:else}
                  <span class="text-text-muted">—</span>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>

<Dialog
  bind:open={revokeOpen}
  title="Revoke this invite?"
  description="The invite link stops working immediately. You can send a new invite later."
>
  {#if pendingRevoke}
    <p class="text-sm text-text-muted">{pendingRevoke.email}</p>
    <div class="mt-4 flex justify-end gap-2">
      <Button variant="ghost" onclick={() => (revokeOpen = false)} disabled={busyId !== ''}>
        Cancel
      </Button>
      <Button variant="danger" onclick={() => void confirmRevoke()} disabled={busyId !== ''}>
        Revoke invite
      </Button>
    </div>
  {/if}
</Dialog>
