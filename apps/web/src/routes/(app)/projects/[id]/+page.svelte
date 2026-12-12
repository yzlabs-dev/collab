<script lang="ts">
  import { ApiRequestError } from '$lib/api/json';
  import Avatar from '$lib/components/ui/Avatar.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import ActivityFeed from '$lib/features/activity/ActivityFeed.svelte';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import { projectsApi } from '$lib/features/projects/api';
  import { session } from '$lib/stores/session.svelte';
  import type { MilestoneDto, ProjectOverviewDto, UserSummaryDto } from '@collab/shared';
  import { resolve } from '$app/paths';
  import { getContext, onMount } from 'svelte';

  const { project, refresh } = getContext<{
    project: import('@collab/shared').ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);

  let overview = $state<ProjectOverviewDto | null>(null);
  let milestones = $state<MilestoneDto[]>([]);
  let loading = $state(true);
  let loadError = $state('');
  let toast = $state('');
  let toastTone = $state<'info' | 'success' | 'error'>('info');

  let manageOpen = $state(false);
  let directory = $state<UserSummaryDto[]>([]);
  let filter = $state('');
  let busyUserId = $state<string | null>(null);
  let manageError = $state('');
  let confirmRemoveId = $state<string | null>(null);

  const isAdmin = $derived(session.user?.role === 'admin');
  const projectId = $derived(project?.id ?? '');
  const members = $derived(overview?.project.members ?? project?.members ?? []);
  const memberIds = $derived(new Set(members.map((member) => member.id)));
  const availableUsers = $derived(
    directory.filter(
      (user) =>
        !memberIds.has(user.id) && user.name.toLowerCase().includes(filter.trim().toLowerCase()),
    ),
  );
  const progressLabel = $derived(`Overall progress for ${project?.name ?? 'this project'}`);

  onMount(() => {
    void load();
  });

  async function load(): Promise<void> {
    if (!projectId) return;
    loading = true;
    loadError = '';
    try {
      [overview, milestones] = await Promise.all([
        projectsApi.overview(projectId),
        projectsApi.milestones(projectId).catch(() => []),
      ]);
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Could not load the overview.';
    } finally {
      loading = false;
    }
  }

  async function openManage(): Promise<void> {
    manageError = '';
    filter = '';
    confirmRemoveId = null;
    manageOpen = true;
    if (directory.length === 0) {
      try {
        directory = await projectsApi.users();
      } catch {
        manageError = 'Could not load the member directory.';
      }
    }
  }

  async function addMember(user: UserSummaryDto): Promise<void> {
    busyUserId = user.id;
    manageError = '';
    try {
      await projectsApi.addMember(projectId, user.id);
      await refresh();
      await load();
      toast = `${user.name} added to the project.`;
      toastTone = 'success';
    } catch (error) {
      manageError =
        error instanceof ApiRequestError && error.code === 'already_member'
          ? `${user.name} is already a member.`
          : error instanceof Error
            ? error.message
            : 'Could not add that person.';
    } finally {
      busyUserId = null;
    }
  }

  async function removeMember(userId: string): Promise<void> {
    const member = members.find((entry) => entry.id === userId);
    busyUserId = userId;
    manageError = '';
    try {
      await projectsApi.removeMember(projectId, userId);
      await refresh();
      await load();
      confirmRemoveId = null;
      toast = `${member?.name ?? 'Member'} removed from the project.`;
      toastTone = 'success';
    } catch (error) {
      manageError = error instanceof Error ? error.message : 'Could not remove that person.';
    } finally {
      busyUserId = null;
    }
  }

  function memberPercent(done: number, total: number): number {
    return total === 0 ? 0 : Math.round((done / total) * 100);
  }
</script>

{#if loading}
  <div aria-busy="true" aria-label="Loading overview" class="space-y-4">
    <Skeleton class="h-32 w-full" />
    <Skeleton class="h-40 w-full" />
  </div>
{:else if loadError}
  <div role="alert" class="space-y-3">
    <p class="text-sm">{loadError}</p>
    <Button onclick={() => void load()}>Try again</Button>
  </div>
{:else if overview}
  <Toast message={toast} tone={toastTone} />

  <div class="grid gap-4 lg:grid-cols-2">
    <section
      class="rounded-lg border border-border bg-surface p-4 lg:col-span-2"
      aria-labelledby="progress-heading"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 id="progress-heading" class="text-base font-semibold">Progress</h2>
        <p class="text-sm text-text-muted">
          {overview.milestoneCounts.completed} of {overview.milestoneCounts.total} milestones ·
          {overview.taskCounts.done} of {overview.taskCounts.total} tasks done
        </p>
      </div>
      <ProgressBar value={overview.progress} label={progressLabel} class="mt-3" />
    </section>

    <section
      class="rounded-lg border border-border bg-surface p-4"
      aria-labelledby="milestones-heading"
    >
      <div class="flex items-center justify-between gap-2">
        <h2 id="milestones-heading" class="text-base font-semibold">Milestones</h2>
        <a
          href={resolve('/(app)/projects/[id]/milestones', { id: projectId })}
          class="text-sm text-accent underline-offset-2 hover:underline"
        >
          View all
        </a>
      </div>
      {#if milestones.length === 0}
        <p class="mt-3 text-sm text-text-muted">No milestones yet.</p>
      {:else}
        <ul class="mt-3 list-none space-y-3 p-0">
          {#each milestones.slice(0, 4) as milestone (milestone.id)}
            <li class="space-y-1">
              <div class="flex items-center justify-between gap-2 text-sm">
                <span class="truncate">{milestone.title}</span>
                <span class="shrink-0 text-text-muted">
                  {milestone.status === 'completed' ? 'Completed' : 'Open'}
                </span>
              </div>
              <ProgressBar value={milestone.percent} label={`${milestone.title} progress`} />
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section class="rounded-lg border border-border bg-surface p-4" aria-labelledby="team-heading">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="team-heading" class="text-base font-semibold">Team progress</h2>
        {#if isAdmin && project?.status === 'active'}
          <Button variant="secondary" onclick={() => void openManage()}>Manage members</Button>
        {/if}
      </div>
      {#if overview.memberProgress.length === 0}
        <p class="mt-3 text-sm text-text-muted">No members yet.</p>
      {:else}
        <ul class="mt-3 list-none space-y-3 p-0">
          {#each overview.memberProgress as member (member.userId)}
            <li class="flex items-center gap-3">
              <Avatar name={member.name} class="size-8" />
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline justify-between gap-2 text-sm">
                  <span class="truncate">{member.name}</span>
                  <span class="shrink-0 text-text-muted">
                    {member.done}/{member.total} done
                  </span>
                </div>
                <ProgressBar
                  value={memberPercent(member.done, member.total)}
                  label={`${member.name} task progress`}
                  class="mt-1"
                />
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section
      class="rounded-lg border border-border bg-surface p-4"
      aria-labelledby="events-heading"
    >
      <h2 id="events-heading" class="text-base font-semibold">Upcoming events</h2>
      {#if overview.upcomingEvents.length === 0}
        <EmptyState
          title="No upcoming events"
          description="Calendar events will appear here once the calendar lands."
          class="mt-3 border-0 bg-transparent py-6"
        />
      {:else}
        <ul class="mt-3 list-none space-y-2 p-0 text-sm">
          {#each overview.upcomingEvents as event (event.id)}
            <li>
              {event.title} ·
              {new Date(event.startsAt).toLocaleString(undefined, {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section
      class="rounded-lg border border-border bg-surface p-4 lg:col-span-2"
      aria-labelledby="activity-heading"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="activity-heading" class="text-base font-semibold">Recent activity</h2>
        <a
          href={resolve('/(app)/projects/[id]/activity', { id: projectId })}
          class="text-sm text-accent underline-offset-2 hover:underline"
        >
          View all
        </a>
      </div>
      <ActivityFeed
        scope="project"
        {projectId}
        limit={5}
        showLoadMore={false}
        compact
        emptyTitle="No activity yet"
        emptyDescription="Project updates will appear here as work happens."
      />
    </section>
  </div>
{/if}

<Dialog
  bind:open={manageOpen}
  title="Manage members"
  description="New members can read public project content."
>
  <div class="space-y-4">
    {#if manageError}
      <p role="alert" class="text-sm text-danger">{manageError}</p>
    {/if}

    <section aria-labelledby="current-members">
      <h2 id="current-members" class="text-sm font-semibold">Current members</h2>
      <ul class="mt-2 list-none space-y-2 p-0">
        {#each members as member (member.id)}
          <li class="flex min-h-11 items-center justify-between gap-2">
            <span class="flex items-center gap-2 text-sm">
              <Avatar name={member.name} src={member.avatarUrl} class="size-7" />
              {member.name}
            </span>
            {#if confirmRemoveId === member.id}
              <span class="flex items-center gap-1">
                <span class="text-xs text-text-muted">Remove?</span>
                <Button
                  variant="danger"
                  onclick={() => void removeMember(member.id)}
                  disabled={busyUserId === member.id}
                  aria-label={`Confirm removing ${member.name}`}
                >
                  Confirm
                </Button>
                <Button variant="ghost" onclick={() => (confirmRemoveId = null)}>Cancel</Button>
              </span>
            {:else}
              <Button
                variant="ghost"
                onclick={() => (confirmRemoveId = member.id)}
                aria-label={`Remove ${member.name} from the project`}
                disabled={member.id === session.user?.id}
              >
                Remove
              </Button>
            {/if}
          </li>
        {/each}
      </ul>
    </section>

    <section aria-labelledby="add-members">
      <h2 id="add-members" class="text-sm font-semibold">Add people</h2>
      <Input label="Find people" type="search" bind:value={filter} class="mt-1" />
      <ul class="mt-2 max-h-52 list-none space-y-1 overflow-y-auto p-0">
        {#each availableUsers as user (user.id)}
          <li class="flex min-h-11 items-center justify-between gap-2">
            <span class="text-sm">{user.name}</span>
            <Button
              variant="secondary"
              onclick={() => void addMember(user)}
              disabled={busyUserId === user.id}
              aria-label={`Add ${user.name} to the project`}
            >
              Add
            </Button>
          </li>
        {:else}
          <li class="text-sm text-text-muted">No one left to add.</li>
        {/each}
      </ul>
    </section>

    <div class="flex justify-end">
      <Button variant="ghost" onclick={() => (manageOpen = false)}>Done</Button>
    </div>
  </div>
</Dialog>
