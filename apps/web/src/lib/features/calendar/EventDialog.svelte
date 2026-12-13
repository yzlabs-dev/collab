<!--
  EventDialog: create or edit a calendar event.
  Validation follows the shared input rules; a 409 version_conflict shows a
  banner with the server copy and a Reload action.
-->
<script lang="ts">
  import { ApiRequestError } from '$lib/api/json';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Textarea from '$lib/components/ui/Textarea.svelte';
  import { projects } from '$lib/features/projects/store.svelte';
  import { projectsApi } from '$lib/features/projects/api';
  import { session } from '$lib/stores/session.svelte';
  import type {
    CalendarEventDto,
    CreateEventInput,
    ProjectMemberSummary,
    UpdateEventInput,
  } from '@collab/shared';
  import { CalendarClock, Plus, X } from 'lucide-svelte';
  import { calendarApi } from './api';
  import {
    endOfZonedDay,
    formatTimeInZone,
    localMinutesToUtc,
    startOfZonedDay,
    zonedDateKey,
  } from './time';

  export interface EventDialogProps {
    open?: boolean;
    event?: CalendarEventDto | null;
    defaultDateKey: string;
    projectId?: string | null;
    viewerTimezone: string;
    onsaved: (event: CalendarEventDto) => void;
  }

  let {
    open = $bindable(false),
    event = null,
    defaultDateKey,
    projectId = null,
    viewerTimezone,
    onsaved,
  }: EventDialogProps = $props();

  let currentEvent = $state<CalendarEventDto | null>(null);
  let title = $state('');
  let scope = $state('personal');
  let startDate = $state('');
  let startTime = $state('09:00');
  let endDate = $state('');
  let endTime = $state('10:00');
  let allDay = $state(false);
  let timezone = $state('');
  let location = $state('');
  let meetingUrl = $state('');
  let attendeeIds = $state<string[]>([]);
  let reminders = $state<number[]>([15]);
  let description = $state('');
  let saving = $state(false);
  let error = $state('');
  let fieldErrors = $state<Record<string, string>>({});
  let conflict = $state<CalendarEventDto | null>(null);
  let members = $state<ProjectMemberSummary[]>([]);
  let membersLoading = $state(false);
  let membersError = $state('');
  let wasOpen = false;

  const fixedProjectId = $derived(projectId ?? event?.projectId ?? null);
  const scopeProjectId = $derived(fixedProjectId ?? (scope === 'personal' ? null : scope || null));
  const projectOptions = $derived(projects.items.filter((project) => project.status === 'active'));
  const visibleMembers = $derived(members.filter((member) => member.id !== session.user?.id));
  const fixedProjectName = $derived(
    projects.items.find((project) => project.id === fixedProjectId)?.name ?? 'This project',
  );

  $effect(() => {
    if (open && !wasOpen) {
      wasOpen = true;
      reset();
    }
    if (!open) wasOpen = false;
  });

  $effect(() => {
    if (open && !fixedProjectId && !projects.loaded && !projects.loading && !projects.error) {
      void projects.load();
    }
  });

  $effect(() => {
    const id = scopeProjectId;
    if (open && id) void loadMembers(id);
  });

  function timeValue(ms: number, zone: string): string {
    return formatTimeInZone(ms, zone);
  }

  function applyEvent(value: CalendarEventDto): void {
    currentEvent = value;
    title = value.title;
    scope = value.projectId ?? 'personal';
    allDay = value.allDay;
    timezone = value.timezone;
    startDate = zonedDateKey(value.startsAt, value.timezone);
    endDate = zonedDateKey(value.endsAt, value.timezone);
    startTime = timeValue(value.startsAt, value.timezone);
    endTime = timeValue(value.endsAt, value.timezone);
    location = value.location;
    meetingUrl = value.meetingUrl ?? '';
    attendeeIds = value.attendees.map((attendee) => attendee.id);
    reminders = [...value.reminderOffsets];
    description = value.description;
  }

  function reset(): void {
    error = '';
    fieldErrors = {};
    conflict = null;
    membersError = '';
    if (event) {
      applyEvent(event);
      return;
    }
    currentEvent = null;
    title = '';
    scope = fixedProjectId ?? 'personal';
    allDay = false;
    timezone = viewerTimezone;
    startDate = defaultDateKey;
    endDate = defaultDateKey;
    startTime = '09:00';
    endTime = '10:00';
    location = '';
    meetingUrl = '';
    attendeeIds = [];
    reminders = [15];
    description = '';
  }

  async function loadMembers(projectIdValue: string): Promise<void> {
    membersLoading = true;
    membersError = '';
    try {
      const result = await projectsApi.members(projectIdValue);
      if (scopeProjectId === projectIdValue) members = result;
    } catch (cause) {
      if (scopeProjectId === projectIdValue) {
        members = [];
        membersError = cause instanceof Error ? cause.message : 'Could not load project members.';
      }
    } finally {
      if (scopeProjectId === projectIdValue) membersLoading = false;
    }
  }

  function toggleAttendee(id: string, checked: boolean): void {
    attendeeIds = checked ? [...attendeeIds, id] : attendeeIds.filter((value) => value !== id);
  }

  function updateReminder(index: number, value: string): void {
    const parsed = Number(value);
    reminders = reminders.map((offset, current) =>
      current === index ? (Number.isFinite(parsed) ? parsed : 0) : offset,
    );
  }

  function timeToMinutes(value: string): number | null {
    const [hour, minute] = value.split(':').map(Number);
    if (hour === undefined || minute === undefined || Number.isNaN(hour) || Number.isNaN(minute)) {
      return null;
    }
    return hour * 60 + minute;
  }

  function validateMeetingUrl(): boolean {
    const value = meetingUrl.trim();
    if (!value) return true;
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function validate(): boolean {
    const errors: Record<string, string> = {};
    if (!title.trim()) errors.title = 'Enter a title.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      errors.start = 'Choose valid start and end dates.';
    } else if (endDate < startDate) {
      errors.end = 'The event ends before it starts.';
    }
    if (!allDay) {
      const startMinutes = timeToMinutes(startTime);
      const endMinutes = timeToMinutes(endTime);
      if (startMinutes === null || endMinutes === null) {
        errors.start = 'Choose valid start and end times.';
      } else if (startDate === endDate && endMinutes < startMinutes) {
        errors.end = 'The event ends before it starts.';
      }
    }
    if (!validateMeetingUrl()) errors.meetingUrl = 'Enter a valid http(s) meeting link.';
    if (new Set(reminders).size !== reminders.length) {
      errors.reminders = 'Reminder offsets must be unique.';
    } else if (
      reminders.some((offset) => !Number.isInteger(offset) || offset < 0 || offset > 10_080)
    ) {
      errors.reminders = 'Reminders must be 0 to 10,080 minutes before the event.';
    }
    fieldErrors = errors;
    return Object.keys(errors).length === 0;
  }

  async function submit(): Promise<void> {
    error = '';
    if (!validate()) return;
    const startMinutes = allDay ? 0 : timeToMinutes(startTime);
    const endMinutes = allDay ? 0 : timeToMinutes(endTime);
    if (!allDay && (startMinutes === null || endMinutes === null)) return;

    const startsAt = allDay
      ? startOfZonedDay(startDate, timezone)
      : localMinutesToUtc(startDate, startMinutes ?? 0, timezone);
    const endsAt = allDay
      ? endOfZonedDay(endDate, timezone)
      : localMinutesToUtc(endDate, endMinutes ?? 0, timezone);
    if (endsAt < startsAt) {
      fieldErrors = { ...fieldErrors, end: 'The event ends before it starts.' };
      return;
    }

    const shared = {
      title: title.trim(),
      description: description.trim(),
      location: location.trim(),
      meetingUrl: meetingUrl.trim() ? meetingUrl.trim() : null,
      startsAt,
      endsAt,
      allDay,
      timezone,
      attendeeIds: scopeProjectId ? attendeeIds : [],
      reminderOffsets: reminders,
    };

    saving = true;
    try {
      const saved = currentEvent
        ? await calendarApi.update(currentEvent.id, {
            ...shared,
            version: currentEvent.version,
          } satisfies UpdateEventInput)
        : await calendarApi.create({
            ...shared,
            ...(scopeProjectId ? { projectId: scopeProjectId } : {}),
            visibility: 'public',
          } satisfies CreateEventInput);
      onsaved(saved);
      open = false;
    } catch (cause) {
      if (cause instanceof ApiRequestError) {
        if (cause.code === 'version_conflict') {
          conflict =
            typeof cause.details === 'object' && cause.details !== null && 'event' in cause.details
              ? ((cause.details as { event: CalendarEventDto }).event ?? null)
              : null;
          error =
            'This event changed since you loaded it. Reload the latest copy before saving again.';
        } else {
          error = cause.message;
        }
      } else {
        error = cause instanceof Error ? cause.message : 'Could not save the event.';
      }
    } finally {
      saving = false;
    }
  }

  function reloadConflict(): void {
    if (!conflict) return;
    applyEvent(conflict);
    conflict = null;
    error = '';
    fieldErrors = {};
  }
</script>

<Dialog
  bind:open
  title={currentEvent ? 'Edit event' : 'New event'}
  description={currentEvent
    ? 'Update the event and save your changes.'
    : 'Add an event to your calendar.'}
  class="max-h-[calc(100dvh-2rem)] w-[min(44rem,calc(100vw-2rem))] overflow-y-auto"
>
  <form
    class="space-y-4"
    onsubmit={(event) => {
      event.preventDefault();
      void submit();
    }}
  >
    {#if error}
      <div role="alert" class="rounded-md border border-danger bg-surface p-3 text-sm">
        <p class="text-danger">{error}</p>
        {#if conflict}
          <Button variant="secondary" class="mt-2" onclick={reloadConflict}>Reload latest</Button>
        {/if}
      </div>
    {/if}

    <Input label="Title" bind:value={title} error={fieldErrors.title} required />

    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div class="flex flex-col gap-1">
        <label for="event-scope" class="text-sm font-medium text-text">Scope</label>
        {#if fixedProjectId}
          <p
            id="event-scope"
            class="flex min-h-11 items-center rounded-md border border-border bg-surface px-3 text-sm"
          >
            Project · {fixedProjectName}
          </p>
        {:else}
          <select
            id="event-scope"
            bind:value={scope}
            class="min-h-11 w-full rounded-md border border-border bg-surface px-3 text-sm text-text"
          >
            <option value="personal">Personal</option>
            {#each projectOptions as project (project.id)}
              <option value={project.id}>{project.name}</option>
            {/each}
          </select>
        {/if}
      </div>
      <label class="flex min-h-11 items-center gap-2 self-end text-sm">
        <input type="checkbox" bind:checked={allDay} class="size-5 rounded-sm border-border" />
        All day
      </label>
    </div>

    <fieldset class="space-y-2">
      <legend class="text-sm font-medium text-text">When</legend>
      <p class="flex items-center gap-1 text-xs text-text-muted">
        <CalendarClock size={13} aria-hidden="true" />
        Times use {timezone}{timezone === viewerTimezone ? ' (your timezone)' : ''}.
      </p>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="Start date"
          type="date"
          bind:value={startDate}
          error={fieldErrors.start}
          required
        />
        {#if !allDay}
          <Input label="Start time" type="time" bind:value={startTime} required />
        {/if}
        <Input label="End date" type="date" bind:value={endDate} error={fieldErrors.end} required />
        {#if !allDay}
          <Input label="End time" type="time" bind:value={endTime} required />
        {/if}
      </div>
    </fieldset>

    <Input label="Location" bind:value={location} />
    <Input
      label="Meeting link"
      type="url"
      placeholder="https://meet.example.com/room"
      bind:value={meetingUrl}
      error={fieldErrors.meetingUrl}
    />

    {#if scopeProjectId}
      <fieldset class="space-y-2">
        <legend class="text-sm font-medium text-text">Attendees</legend>
        {#if membersLoading}
          <p class="text-sm text-text-muted">Loading project members…</p>
        {:else if membersError}
          <p class="text-sm text-danger">{membersError}</p>
        {:else if visibleMembers.length === 0}
          <p class="text-sm text-text-muted">No other project members are available.</p>
        {:else}
          <ul class="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {#each visibleMembers as member (member.id)}
              <li>
                <label class="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={attendeeIds.includes(member.id)}
                    onchange={(event) => toggleAttendee(member.id, event.currentTarget.checked)}
                    class="size-4 rounded-sm border-border"
                  />
                  {member.name}
                </label>
              </li>
            {/each}
          </ul>
        {/if}
      </fieldset>
    {/if}

    <fieldset class="space-y-2">
      <legend class="text-sm font-medium text-text">Reminders</legend>
      <p class="text-xs text-text-muted">Default is 15 minutes before. Up to three per event.</p>
      {#each reminders as offset, index (index)}
        <div class="flex items-end gap-2">
          <div class="flex-1">
            <Input
              label={`Reminder ${index + 1} (minutes before)`}
              type="number"
              min="0"
              max="10080"
              value={String(offset)}
              oninput={(event) => updateReminder(index, event.currentTarget.value)}
              error={fieldErrors.reminders}
            />
          </div>
          <Button
            variant="ghost"
            aria-label={`Remove reminder ${index + 1}`}
            onclick={() => (reminders = reminders.filter((_, current) => current !== index))}
          >
            <X size={16} aria-hidden="true" />
          </Button>
        </div>
      {/each}
      {#if reminders.length < 3}
        <Button variant="secondary" onclick={() => (reminders = [...reminders, 30])}>
          <Plus size={16} aria-hidden="true" />
          Add reminder
        </Button>
      {/if}
    </fieldset>

    <Textarea label="Description" rows={3} bind:value={description} />

    <div class="flex flex-wrap justify-end gap-2">
      <Button variant="secondary" onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" loading={saving}>
        {currentEvent ? 'Save changes' : 'Create event'}
      </Button>
    </div>
  </form>
</Dialog>
