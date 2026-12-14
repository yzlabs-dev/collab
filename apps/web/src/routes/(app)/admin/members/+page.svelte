<script lang="ts">
  import { apiFetch } from '$lib/api/request';
  import type { AdminUserDto } from '@collab/shared';
  import { onMount } from 'svelte';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import { normalizeApiError } from '$lib/api/errors';

  type ActionKind = 'promote' | 'demote' | 'disable' | 'enable';

  const actionCopy: Record<ActionKind, { title: string; confirm: string; success: string }> = {
    promote: {
      title: 'Promote to admin?',
      confirm: 'Promote',
      success: 'Member promoted to admin.',
    },
    demote: {
      title: 'Demote to member?',
      confirm: 'Demote',
      success: 'Admin demoted to member.',
    },
    disable: {
      title: 'Disable this user?',
      confirm: 'Disable user',
      success: 'User disabled and signed out.',
    },
    enable: { title: 'Enable this user?', confirm: 'Enable user', success: 'User enabled.' },
  };

  let users = $state<AdminUserDto[]>([]);
  let loading = $state(true);
  let loadError = $state('');
  let toast = $state('');
  let toastTone = $state<'info' | 'success' | 'error'>('info');
  let pending = $state<{ user: AdminUserDto; kind: ActionKind } | null>(null);
  let dialogOpen = $state(false);
  let busy = $state(false);
  let actionError = $state('');

  const action = $derived(pending ? actionCopy[pending.kind] : null);
  const dialogTitle = $derived(
    pending ? `${action?.title ?? ''} ${pending.user.name}` : 'Confirm action',
  );

  onMount(() => {
    void load();
  });

  async function load(): Promise<void> {
    loading = true;
    loadError = '';
    try {
      const response = await apiFetch('/api/v1/admin/users');
      if (!response.ok) {
        const error = await normalizeApiError(response);
        throw new Error(error.error.message);
      }
      users = (await response.json()) as AdminUserDto[];
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Could not load members.';
    } finally {
      loading = false;
    }
  }

  function requestAction(user: AdminUserDto, kind: ActionKind): void {
    pending = { user, kind };
    actionError = '';
    dialogOpen = true;
  }

  async function confirmAction(): Promise<void> {
    if (!pending || !action) return;
    busy = true;
    actionError = '';
    try {
      const body =
        pending.kind === 'promote' || pending.kind === 'demote'
          ? { role: pending.kind === 'promote' ? 'admin' : 'member' }
          : { status: pending.kind === 'enable' ? 'active' : 'disabled' };
      const response = await apiFetch(`/api/v1/admin/users/${pending.user.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const error = await normalizeApiError(response);
        actionError =
          error.error.code === 'last_admin'
            ? 'The last active admin cannot be demoted or disabled. Promote or enable someone else first.'
            : error.error.message;
        toast = actionError;
        toastTone = 'error';
        return;
      }
      const updated = (await response.json()) as AdminUserDto;
      users = users.map((user) => (user.id === updated.id ? updated : user));
      toast = action.success;
      toastTone = 'success';
      dialogOpen = false;
      pending = null;
    } catch {
      actionError = 'The change did not go through. Try again.';
      toast = actionError;
      toastTone = 'error';
    } finally {
      busy = false;
    }
  }

  function formatLastLogin(value: number | null): string {
    return value === null ? 'Never' : new Date(value).toLocaleString();
  }
</script>

<svelte:head>
  <title>Members · collab</title>
</svelte:head>

<div class="space-y-6">
  <header>
    <h1 class="text-2xl font-semibold">Members</h1>
    <p class="mt-1 text-sm text-text-muted">Promote, demote, disable or enable people.</p>
  </header>

  <Toast message={toast} tone={toastTone} />

  {#if loading}
    <div role="status" aria-busy="true" aria-label="Loading members" class="space-y-2">
      <Skeleton class="h-10 w-full" />
      <Skeleton class="h-10 w-full" />
    </div>
  {:else if loadError}
    <div role="alert" class="space-y-3">
      <p class="text-sm text-text">{loadError}</p>
      <Button onclick={() => void load()}>Try again</Button>
    </div>
  {:else if users.length === 0}
    <EmptyState
      title="No members yet"
      description="People appear here after they accept an invite."
    />
  {:else}
    <div class="overflow-x-auto rounded-xl bg-surface">
      <table class="w-full text-left text-sm">
        <caption class="sr-only">Members, their role, status and last sign-in</caption>
        <thead class="text-xs uppercase tracking-wide text-text-muted">
          <tr>
            <th scope="col" class="px-3 py-2 font-medium">Name</th>
            <th scope="col" class="px-3 py-2 font-medium">Email</th>
            <th scope="col" class="px-3 py-2 font-medium">Role</th>
            <th scope="col" class="px-3 py-2 font-medium">Status</th>
            <th scope="col" class="px-3 py-2 font-medium">Last login</th>
            <th scope="col" class="px-3 py-2 font-medium">Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each users as user (user.id)}
            <tr class="border-t border-line align-middle hover:bg-surface-hover">
              <td class="px-3 py-2">
                <span class="flex items-center gap-2">
                  <Avatar name={user.name} size={24} />{user.name}
                </span>
              </td>
              <td class="px-3 py-2 text-text-muted">{user.email}</td>
              <td class="px-3 py-2">
                <Badge tone={user.role === 'admin' ? 'info' : 'neutral'}>{user.role}</Badge>
              </td>
              <td class="px-3 py-2">
                <Badge tone={user.status === 'active' ? 'success' : 'danger'}>
                  {user.status}
                </Badge>
              </td>
              <td class="px-3 py-2 text-text-muted">{formatLastLogin(user.lastLoginAt)}</td>
              <td class="px-3 py-2">
                <div class="flex flex-wrap gap-2">
                  {#if user.role === 'member'}
                    <Button
                      variant="ghost"
                      onclick={() => requestAction(user, 'promote')}
                      aria-label={`Promote ${user.name} to admin`}
                    >
                      Promote
                    </Button>
                  {:else}
                    <Button
                      variant="ghost"
                      onclick={() => requestAction(user, 'demote')}
                      aria-label={`Demote ${user.name} to member`}
                    >
                      Demote
                    </Button>
                  {/if}
                  {#if user.status === 'active'}
                    <Button
                      variant="ghost"
                      onclick={() => requestAction(user, 'disable')}
                      aria-label={`Disable ${user.name}`}
                    >
                      Disable
                    </Button>
                  {:else}
                    <Button
                      variant="ghost"
                      onclick={() => requestAction(user, 'enable')}
                      aria-label={`Enable ${user.name}`}
                    >
                      Enable
                    </Button>
                  {/if}
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>

<Dialog bind:open={dialogOpen} title={dialogTitle} description="This takes effect immediately.">
  {#if pending}
    <p class="text-sm text-text-muted">
      {pending.user.name} · {pending.user.email}
    </p>
    {#if actionError}
      <p role="alert" class="mt-3 text-sm text-danger">{actionError}</p>
    {/if}
    <div class="mt-4 flex justify-end gap-2">
      <Button variant="ghost" onclick={() => (dialogOpen = false)} disabled={busy}>Cancel</Button>
      <Button onclick={() => void confirmAction()} disabled={busy}>
        {busy ? 'Saving…' : (action?.confirm ?? 'Confirm')}
      </Button>
    </div>
  {/if}
</Dialog>
