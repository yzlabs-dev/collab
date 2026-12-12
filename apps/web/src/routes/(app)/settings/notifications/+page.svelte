<script lang="ts">
  import type {
    NotificationPreferencesDto,
    NotificationType,
    PushSubscriptionSummaryDto,
  } from '@collab/shared';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import PreferenceMatrix, {
    type PreferenceField,
  } from '$lib/features/notifications/PreferenceMatrix.svelte';
  import IosInstallHint from '$lib/features/pwa/IosInstallHint.svelte';
  import { notificationsApi } from '$lib/features/notifications/api';
  import { projects } from '$lib/features/projects/store.svelte';
  import {
    getPushState,
    subscribeToPush,
    unsubscribeFromPush,
    type PushState,
  } from '$lib/push/subscribe';
  import {
    notifications,
    quietToastsEnabled,
    setQuietToasts,
  } from '$lib/stores/notifications.svelte';
  import { onMount } from 'svelte';

  let preferences = $state<NotificationPreferencesDto | null>(null);
  let loading = $state(true);
  let error = $state('');
  let status = $state('');
  let savingKey = $state('');

  let quiet = $state(quietToastsEnabled());
  let pushState = $state<PushState | 'checking'>('checking');
  let pushBusy = $state(false);
  let pushMessage = $state('');
  let testing = $state(false);
  let devices = $state<PushSubscriptionSummaryDto[] | null>(null);
  let devicesError = $state('');
  let removingDevice = $state('');

  onMount(() => {
    void load();
  });

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      const [prefs, state, subscribed] = await Promise.all([
        notificationsApi.preferences(),
        getPushState().catch(() => 'unsupported' as PushState),
        notificationsApi.subscriptions().catch(() => [] as PushSubscriptionSummaryDto[]),
      ]);
      preferences = prefs;
      pushState = state;
      devices = subscribed;
      notifications.applyPreferences(prefs, false);
      await projects.load();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load notification settings.';
    } finally {
      loading = false;
    }
  }

  async function updatePreference(
    type: NotificationType,
    field: PreferenceField,
    value: boolean,
  ): Promise<void> {
    if (!preferences || savingKey) return;
    const current = preferences.items.find((item) => item.type === type);
    if (!current) return;

    const previous = preferences;
    const nextItem = { ...current, [field]: value };
    preferences = {
      ...preferences,
      items: preferences.items.map((item) => (item.type === type ? nextItem : item)),
    };
    savingKey = `${type}:${field}`;
    error = '';
    status = '';
    try {
      const updated = await notificationsApi.updatePreferences([
        {
          type,
          inApp: nextItem.inApp,
          push: nextItem.push,
          email: nextItem.email,
        },
      ]);
      preferences = updated;
      notifications.applyPreferences(updated);
      status = 'Notification preferences saved.';
    } catch (cause) {
      preferences = previous;
      error = cause instanceof Error ? cause.message : 'Could not save that preference.';
    } finally {
      savingKey = '';
    }
  }

  async function toggleMute(projectId: string, muted: boolean): Promise<void> {
    if (!preferences || savingKey) return;
    const previous = preferences;
    const mutedIds = muted
      ? [...new Set([...preferences.mutedProjectIds, projectId])]
      : preferences.mutedProjectIds.filter((id) => id !== projectId);
    preferences = { ...preferences, mutedProjectIds: mutedIds };
    savingKey = `mute:${projectId}`;
    error = '';
    status = '';
    try {
      if (muted) await notificationsApi.muteProject(projectId);
      else await notificationsApi.unmuteProject(projectId);
      notifications.applyPreferences(preferences);
      status = muted ? 'Project muted.' : 'Project unmuted.';
    } catch (cause) {
      preferences = previous;
      error = cause instanceof Error ? cause.message : 'Could not update the project mute.';
    } finally {
      savingKey = '';
    }
  }

  async function enablePush(): Promise<void> {
    pushBusy = true;
    pushMessage = '';
    error = '';
    try {
      const next = await subscribeToPush();
      pushState = next;
      if (next === 'subscribed') {
        pushMessage = '';
        devices = await notificationsApi.subscriptions().catch(() => devices);
      } else if (next === 'denied') {
        pushMessage =
          'Notifications are blocked. Allow them in your browser’s site settings, then reload this page.';
      } else if (next === 'needs-install') {
        pushMessage = 'Add collab to your Home Screen before enabling push on iOS or iPadOS.';
      } else if (next === 'unsupported') {
        pushMessage = 'This browser does not support push notifications.';
      } else {
        pushMessage = 'Permission was not granted, so this device stays unsubscribed.';
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not enable push notifications.';
      pushState = await getPushState().catch(() => pushState);
    } finally {
      pushBusy = false;
    }
  }

  async function disablePush(): Promise<void> {
    pushBusy = true;
    pushMessage = '';
    error = '';
    try {
      pushState = await unsubscribeFromPush();
      devices = await notificationsApi.subscriptions().catch(() => devices);
      pushMessage = 'Push notifications are off on this device.';
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not disable push notifications.';
    } finally {
      pushBusy = false;
    }
  }

  async function sendTest(): Promise<void> {
    testing = true;
    pushMessage = '';
    try {
      const { sent } = await notificationsApi.testPush();
      pushMessage =
        sent === 0
          ? 'No subscribed devices received the test notification.'
          : `Test notification sent to ${sent} device${sent === 1 ? '' : 's'}.`;
      devices = await notificationsApi.subscriptions().catch(() => devices);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not send a test notification.';
    } finally {
      testing = false;
    }
  }

  async function removeDevice(device: PushSubscriptionSummaryDto): Promise<void> {
    removingDevice = device.id;
    devicesError = '';
    try {
      await notificationsApi.removeSubscription(device.id);
      if (device.current) {
        await unsubscribeFromPush().catch(() => undefined);
        pushState = await getPushState().catch(() => pushState);
      }
      devices = devices?.filter((item) => item.id !== device.id) ?? [];
      pushMessage = 'That subscribed device was removed.';
    } catch (cause) {
      devicesError =
        cause instanceof Error ? cause.message : 'Could not remove that subscribed device.';
    } finally {
      removingDevice = '';
    }
  }
</script>

<svelte:head>
  <title>Notification settings · collab</title>
</svelte:head>

<div class="flex flex-wrap items-end justify-between gap-3">
  <div>
    <h1 class="text-2xl font-semibold">Notification settings</h1>
    <p class="mt-1 text-sm text-text-muted">
      Choose which events reach you in the app, by push and by email.
    </p>
  </div>
  <a
    href={resolve('/notifications')}
    class="text-sm text-accent underline-offset-2 hover:underline"
    onclick={(event) => {
      event.preventDefault();
      void goto(resolve('/notifications'));
    }}
  >
    Open notifications
  </a>
</div>

<IosInstallHint />

{#if status}
  <p role="status" aria-live="polite" class="mt-4 text-sm text-text-muted">{status}</p>
{/if}
{#if error}
  <p role="alert" class="mt-4 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
    {error}
  </p>
{/if}

{#if loading}
  <div
    role="status"
    aria-busy="true"
    aria-label="Loading notification settings"
    class="mt-6 space-y-3"
  >
    <Skeleton class="h-40 w-full" />
    <Skeleton class="h-32 w-full" />
  </div>
{:else if preferences}
  <div class="mt-8 space-y-10">
    <section aria-labelledby="preference-matrix-heading">
      <h2 id="preference-matrix-heading" class="text-lg font-semibold">Notifications by type</h2>
      <p class="mt-1 text-sm text-text-muted">
        In-app notifications appear in the bell. Push requires an enabled device below. Email is
        available only for critical notifications.
      </p>
      <div class="mt-4">
        <PreferenceMatrix
          items={preferences.items}
          disabled={savingKey !== ''}
          onchange={(type, field, value) => void updatePreference(type, field, value)}
        />
      </div>
    </section>

    <section aria-labelledby="quiet-toasts-heading">
      <h2 id="quiet-toasts-heading" class="text-lg font-semibold">In-app toasts</h2>
      <label class="mt-3 flex max-w-xl items-start gap-3 text-sm">
        <input
          type="checkbox"
          class="mt-0.5 size-5 accent-accent"
          checked={quiet === false}
          onchange={(event) => {
            quiet = !event.currentTarget.checked;
            setQuietToasts(quiet);
            status = quiet ? 'In-app toasts turned off.' : 'In-app toasts turned on.';
          }}
        />
        <span>
          Show a toast when a new notification arrives while I am using collab.
          <span class="mt-0.5 block text-xs text-text-muted">
            Toasts are never shown in the background; push handles those. This setting is stored on
            this device and is announced politely to screen readers.
          </span>
        </span>
      </label>
    </section>

    <section aria-labelledby="muted-projects-heading">
      <h2 id="muted-projects-heading" class="text-lg font-semibold">Muted projects</h2>
      <p class="mt-1 text-sm text-text-muted">
        Muted projects stay quiet except for mentions, direct messages and reminders.
      </p>
      {#if projects.loading && projects.items.length === 0}
        <p class="mt-3 text-sm text-text-muted" aria-busy="true">Loading projects…</p>
      {:else if projects.items.length === 0}
        <p class="mt-3 text-sm text-text-muted">You are not a member of any projects yet.</p>
      {:else}
        <ul class="mt-3 m-0 max-w-xl list-none space-y-1 p-0">
          {#each projects.items as project (project.id)}
            <li>
              <label class="flex min-h-11 items-center gap-3 rounded-md px-1 text-sm">
                <input
                  type="checkbox"
                  class="size-5 accent-accent"
                  checked={preferences.mutedProjectIds.includes(project.id)}
                  disabled={savingKey === `mute:${project.id}`}
                  onchange={(event) => void toggleMute(project.id, event.currentTarget.checked)}
                />
                Mute {project.name}
              </label>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section aria-labelledby="push-heading">
      <h2 id="push-heading" class="text-lg font-semibold">Push notifications</h2>
      <div class="mt-3 max-w-xl space-y-3 rounded-lg border border-border bg-surface p-4">
        {#if pushState === 'checking'}
          <p class="text-sm text-text-muted" aria-busy="true">Checking this device…</p>
        {:else if pushState === 'unsupported'}
          <p class="text-sm">
            Push notifications are not supported in this browser. You will still see in-app
            notifications when collab is open.
          </p>
        {:else if pushState === 'needs-install'}
          <p class="text-sm">
            On iPhone and iPad, push notifications work only in the installed app.
          </p>
          <p class="text-sm text-text-muted">
            Open the Share menu in Safari, choose “Add to Home Screen”, then open collab from your
            Home Screen and enable push here.
          </p>
        {:else if pushState === 'denied'}
          <p class="text-sm">Notifications are blocked for this site.</p>
          <p class="text-sm text-text-muted">
            Allow notifications in your browser’s site settings, then reload this page. We cannot
            ask again from the app after the permission is denied.
          </p>
        {:else if pushState === 'subscribed'}
          <p class="text-sm">Push notifications are enabled on this device.</p>
          <Button variant="secondary" loading={pushBusy} onclick={() => void disablePush()}>
            Turn off on this device
          </Button>
        {:else}
          <p class="text-sm">
            Enable push to hear about mentions and reminders when collab is closed.
          </p>
          <p class="text-sm text-text-muted">
            Your browser will ask for permission only after you choose Enable.
          </p>
          <Button loading={pushBusy} onclick={() => void enablePush()}>
            Enable push on this device
          </Button>
        {/if}

        {#if pushMessage}
          <p role="status" aria-live="polite" class="text-sm text-text-muted">{pushMessage}</p>
        {/if}

        <div class="flex flex-wrap items-center gap-3 border-t border-border pt-3">
          <Button variant="secondary" loading={testing} onclick={() => void sendTest()}>
            Send test notification
          </Button>
          <p class="text-xs text-text-muted">Sends only to your own subscribed devices.</p>
        </div>
      </div>
    </section>

    <section aria-labelledby="devices-heading">
      <h2 id="devices-heading" class="text-lg font-semibold">Subscribed devices</h2>
      <p class="mt-1 text-sm text-text-muted">
        Devices that receive push notifications for this account. Remove any you no longer use.
      </p>
      {#if devices === null}
        <p class="mt-3 text-sm text-text-muted" aria-busy="true">Loading subscribed devices…</p>
      {:else if devices.length === 0}
        <p class="mt-3 text-sm text-text-muted">No devices are subscribed to push yet.</p>
      {:else}
        <ul
          class="mt-3 m-0 max-w-xl list-none divide-y divide-border rounded-lg border border-border bg-surface p-0"
        >
          {#each devices as device (device.id)}
            <li class="flex flex-wrap items-center gap-3 p-4">
              <div class="min-w-0 flex-1">
                <p class="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {device.deviceLabel}
                  {#if device.current}
                    <Badge tone="success">This device</Badge>
                  {/if}
                </p>
                <p class="mt-1 text-xs text-text-muted">
                  Subscribed {new Date(device.createdAt).toLocaleDateString()}
                </p>
              </div>
              <Button
                variant="secondary"
                loading={removingDevice === device.id}
                onclick={() => void removeDevice(device)}
              >
                Remove
              </Button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if devicesError}
        <p role="alert" class="mt-3 text-sm text-danger">{devicesError}</p>
      {/if}
    </section>
  </div>
{/if}
