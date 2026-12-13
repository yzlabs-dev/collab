<!--
  My reminders: pending reminders with cancel, a create form whose wall-clock
  input resolves in the profile timezone, and recent past reminders with a
  "Done" action that acknowledges the related notification.
-->
<script lang="ts">
  import { DEFAULT_TIMEZONE, type ReminderDto } from '@collab/shared';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { localMinutesToUtc } from '$lib/features/calendar/time';
  import { remindersApi } from '$lib/features/reminders/api';
  import { session } from '$lib/stores/session.svelte';

  let pending = $state<ReminderDto[]>([]);
  let past = $state<ReminderDto[]>([]);
  let loading = $state(true);
  let error = $state('');
  let status = $state('');
  let busy = $state(false);
  let loaded = false;

  let text = $state('');
  let remindAtLocal = $state('');

  const timeZone = $derived(session.user?.timezone ?? DEFAULT_TIMEZONE);

  $effect(() => {
    if (!loaded) {
      loaded = true;
      void load();
    }
  });

  function formatWhen(ms: number): string {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
    }).format(new Date(ms));
  }

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      const [nextPending, nextPast] = await Promise.all([
        remindersApi.list('pending'),
        remindersApi.list('past'),
      ]);
      pending = nextPending;
      past = nextPast;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load reminders.';
    } finally {
      loading = false;
    }
  }

  function resolveInput(value: string): number | null {
    const [date, time] = value.split('T');
    if (!date || !time) return null;
    const [hour = Number.NaN, minute = Number.NaN] = time.split(':').map(Number);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return localMinutesToUtc(date, hour * 60 + minute, timeZone);
  }

  async function create(): Promise<void> {
    if (busy) return;
    const trimmed = text.trim();
    const remindAt = resolveInput(remindAtLocal);
    if (!trimmed) {
      error = 'Add what the reminder should say.';
      return;
    }
    if (remindAt === null) {
      error = 'Choose when to be reminded.';
      return;
    }
    busy = true;
    error = '';
    status = '';
    try {
      await remindersApi.create({ text: trimmed, remindAt });
      text = '';
      remindAtLocal = '';
      status = 'Reminder created.';
      await load();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not create the reminder.';
    } finally {
      busy = false;
    }
  }

  async function cancel(reminder: ReminderDto): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    status = '';
    try {
      await remindersApi.cancel(reminder.id);
      status = 'Reminder cancelled.';
      await load();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not cancel the reminder.';
    } finally {
      busy = false;
    }
  }

  async function acknowledge(reminder: ReminderDto): Promise<void> {
    if (busy) return;
    busy = true;
    error = '';
    status = '';
    try {
      await remindersApi.ack(reminder.id);
      status = 'Reminder marked done.';
      await load();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not update the reminder.';
    } finally {
      busy = false;
    }
  }

  const statusLabels: Record<ReminderDto['status'], string> = {
    pending: 'Pending',
    sent: 'Sent',
    acknowledged: 'Done',
    cancelled: 'Cancelled',
  };
</script>

<svelte:head>
  <title>Reminders · collab</title>
</svelte:head>

<div class="mx-auto max-w-3xl space-y-5">
  <header class="space-y-1">
    <h1 class="text-2xl font-semibold">Reminders</h1>
    <p class="text-sm text-text-muted">
      Private to you. Times use your profile timezone ({timeZone}).
    </p>
  </header>

  <section class="rounded-lg border border-border bg-surface p-4" aria-labelledby="new-heading">
    <h2 id="new-heading" class="text-base font-semibold">New reminder</h2>
    <form
      class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"
      onsubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <label class="text-sm">
        <span class="mb-1 block text-text-muted">What</span>
        <input
          class="min-h-9 w-full rounded-md border border-border bg-surface px-3 text-sm text-text"
          maxlength="500"
          required
          bind:value={text}
          placeholder="Check the deploy"
        />
      </label>
      <label class="text-sm">
        <span class="mb-1 block text-text-muted">When</span>
        <input
          type="datetime-local"
          class="min-h-9 rounded-md border border-border bg-surface px-3 text-sm text-text"
          required
          bind:value={remindAtLocal}
        />
      </label>
      <button
        type="submit"
        class="inline-flex min-h-9 items-center justify-center rounded-md bg-accent px-3 text-sm font-medium text-accent-text disabled:opacity-60"
        disabled={busy}
      >
        Add reminder
      </button>
    </form>
  </section>

  {#if status}
    <p role="status" class="text-sm text-text-muted">{status}</p>
  {/if}
  {#if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
  {/if}

  {#if loading}
    <div role="status" aria-busy="true" aria-label="Loading reminders" class="space-y-3">
      <Skeleton class="h-24 w-full" />
      <Skeleton class="h-24 w-full" />
    </div>
  {:else}
    <section
      class="rounded-lg border border-border bg-surface p-4"
      aria-labelledby="pending-heading"
    >
      <h2 id="pending-heading" class="text-base font-semibold">Upcoming</h2>
      {#if pending.length === 0}
        <p class="mt-2 text-sm text-text-muted">No reminders scheduled.</p>
      {:else}
        <ul class="mt-3 space-y-2">
          {#each pending as reminder (reminder.id)}
            <li
              class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
            >
              <div class="min-w-0">
                <p class="text-sm text-text">{reminder.text}</p>
                <p class="text-xs text-text-muted">
                  <time datetime={new Date(reminder.remindAt).toISOString()}>
                    {formatWhen(reminder.remindAt)}
                  </time>
                </p>
              </div>
              <button
                type="button"
                class="min-h-8 rounded-md border border-border px-2 text-xs text-text-muted hover:bg-surface-raised hover:text-text"
                disabled={busy}
                onclick={() => void cancel(reminder)}
              >
                Cancel
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section class="rounded-lg border border-border bg-surface p-4" aria-labelledby="past-heading">
      <h2 id="past-heading" class="text-base font-semibold">Past</h2>
      {#if past.length === 0}
        <p class="mt-2 text-sm text-text-muted">Nothing here yet.</p>
      {:else}
        <ul class="mt-3 space-y-2">
          {#each past as reminder (reminder.id)}
            <li
              class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3"
            >
              <div class="min-w-0">
                <p class="text-sm text-text">{reminder.text}</p>
                <p class="text-xs text-text-muted">
                  <time datetime={new Date(reminder.remindAt).toISOString()}>
                    {formatWhen(reminder.remindAt)}
                  </time>
                  · {statusLabels[reminder.status]}
                </p>
              </div>
              {#if reminder.status === 'sent'}
                <button
                  type="button"
                  class="min-h-8 rounded-md border border-border px-2 text-xs text-text-muted hover:bg-surface-raised hover:text-text"
                  disabled={busy}
                  onclick={() => void acknowledge(reminder)}
                >
                  Done
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}
</div>
