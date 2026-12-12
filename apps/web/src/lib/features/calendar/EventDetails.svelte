<!--
  EventDetails: details panel for an event. Attendees can accept or decline;
  the creator and admins can edit or cancel with a confirmation step.
-->
<script lang="ts">
  /* eslint-disable svelte/no-navigation-without-resolve -- external meeting URLs are absolute */
  import { ApiRequestError } from '$lib/api/json';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import type { CalendarEventDto, CalendarResponse } from '@collab/shared';
  import { ExternalLink } from 'lucide-svelte';
  import { session } from '$lib/stores/session.svelte';
  import { calendarApi } from './api';
  import { eventTimeLabel, eventTimezoneLabel, reminderLabel, responseLabel } from './labels';

  export interface EventDetailsProps {
    open?: boolean;
    event: CalendarEventDto;
    viewerTimezone: string;
    onedit: (event: CalendarEventDto) => void;
    onupdated: (event: CalendarEventDto) => void;
  }

  let {
    open = $bindable(false),
    event,
    viewerTimezone,
    onedit,
    onupdated,
  }: EventDetailsProps = $props();

  let localEvent = $state<CalendarEventDto | null>(null);
  const current = $derived(localEvent ?? event);
  let syncedKey = '';
  let busy = $state(false);
  let error = $state('');
  let confirmingCancel = $state(false);

  $effect(() => {
    const key = `${event.id}:${event.version}:${event.status}`;
    if (key !== syncedKey) {
      syncedKey = key;
      localEvent = event;
    }
  });

  const attendee = $derived(
    current.attendees.find((entry) => entry.id === session.user?.id) ?? null,
  );
  const canEdit = $derived(session.isAdmin || current.createdBy === session.user?.id);

  async function respond(response: CalendarResponse): Promise<void> {
    busy = true;
    error = '';
    try {
      localEvent = await calendarApi.respond(localEvent?.id ?? event.id, response);
      onupdated(current);
    } catch (cause) {
      error = cause instanceof ApiRequestError ? cause.message : 'Could not save your response.';
    } finally {
      busy = false;
    }
  }

  async function cancelEvent(): Promise<void> {
    busy = true;
    error = '';
    try {
      localEvent = await calendarApi.cancel(localEvent?.id ?? event.id);
      confirmingCancel = false;
      onupdated(current);
    } catch (cause) {
      error = cause instanceof ApiRequestError ? cause.message : 'Could not cancel the event.';
    } finally {
      busy = false;
    }
  }
</script>

<Dialog
  bind:open
  title={current.title}
  description="Event details"
  class="max-h-[calc(100dvh-2rem)] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto"
>
  {#if error}
    <p role="alert" class="mb-3 rounded-md border border-danger bg-surface p-3 text-sm text-danger">
      {error}
    </p>
  {/if}

  {#if current.status === 'cancelled'}
    <p
      class="mb-3 rounded-md border border-danger bg-surface p-2 text-sm font-semibold text-danger"
    >
      Cancelled
    </p>
  {/if}

  <dl class="space-y-3 text-sm">
    <div>
      <dt class="font-medium text-text-muted">When</dt>
      <dd class="text-text">{eventTimeLabel(current, viewerTimezone)}</dd>
    </div>
    <div>
      <dt class="font-medium text-text-muted">Timezone</dt>
      <dd class="text-text">
        {eventTimezoneLabel(current)}
        <span class="block text-xs text-text-muted">Shown in {viewerTimezone}</span>
      </dd>
    </div>
    {#if current.location}
      <div>
        <dt class="font-medium text-text-muted">Location</dt>
        <dd class="text-text">{current.location}</dd>
      </div>
    {/if}
    {#if current.meetingUrl}
      <div>
        <dt class="font-medium text-text-muted">Meeting</dt>
        <dd>
          <a
            href={current.meetingUrl}
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm font-medium text-text hover:bg-surface-raised"
          >
            Join meeting
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </dd>
      </div>
    {/if}
    {#if current.reminderOffsets.length > 0}
      <div>
        <dt class="font-medium text-text-muted">Reminders</dt>
        <dd class="text-text">
          {current.reminderOffsets.map((offset) => reminderLabel(offset)).join(' · ')}
        </dd>
      </div>
    {/if}
    {#if current.description}
      <div>
        <dt class="font-medium text-text-muted">Description</dt>
        <dd class="whitespace-pre-wrap text-text">{current.description}</dd>
      </div>
    {/if}
  </dl>

  {#if current.attendees.length > 0}
    <section class="mt-4" aria-labelledby="event-attendees-heading">
      <h3 id="event-attendees-heading" class="text-sm font-semibold">Attendees</h3>
      <ul class="mt-2 list-none space-y-2 p-0">
        {#each current.attendees as entry (entry.id)}
          <li class="flex items-center gap-2 text-sm">
            <Avatar name={entry.name} class="size-7" />
            <span class="min-w-0 flex-1 truncate">{entry.name}</span>
            <Badge
              tone={entry.response === 'accepted'
                ? 'success'
                : entry.response === 'declined'
                  ? 'danger'
                  : 'neutral'}
            >
              {responseLabel(entry.response)}
            </Badge>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if attendee && current.status !== 'cancelled'}
    <div class="mt-4 flex flex-wrap gap-2" aria-label="Your response">
      <Button
        variant={attendee.response === 'accepted' ? 'primary' : 'secondary'}
        loading={busy}
        onclick={() => void respond('accepted')}
      >
        Accept
      </Button>
      <Button
        variant={attendee.response === 'declined' ? 'danger' : 'secondary'}
        loading={busy}
        onclick={() => void respond('declined')}
      >
        Decline
      </Button>
    </div>
  {/if}

  {#if canEdit}
    <div class="mt-4 border-t border-border pt-3">
      {#if confirmingCancel}
        <p class="text-sm">Cancel this event for everyone?</p>
        <div class="mt-2 flex flex-wrap gap-2">
          <Button variant="danger" loading={busy} onclick={() => void cancelEvent()}>
            Yes, cancel event
          </Button>
          <Button variant="secondary" onclick={() => (confirmingCancel = false)}>Keep event</Button>
        </div>
      {:else if current.status !== 'cancelled'}
        <div class="flex flex-wrap gap-2">
          <Button variant="secondary" onclick={() => onedit(current)}>Edit event</Button>
          <Button variant="ghost" onclick={() => (confirmingCancel = true)}>Cancel event</Button>
        </div>
      {/if}
    </div>
  {/if}
</Dialog>
