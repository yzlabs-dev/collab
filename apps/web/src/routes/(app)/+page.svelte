<!--
  Home: today's work at a glance. Later tasks fill the events, chat and
  activity slots without changing this layout.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import ActivityFeed from '$lib/features/activity/ActivityFeed.svelte';
  import HomeEvents from '$lib/features/calendar/HomeEvents.svelte';
  import { loadMyTasks, loadProjects } from '$lib/features/personal/api';
  import {
    dateOnlyInDays,
    formatDateOnly,
    isOverdue,
    todayDateOnly,
  } from '$lib/features/tasks/labels';
  import { session } from '$lib/stores/session.svelte';
  import type { ProjectDto, TaskDto } from '@collab/shared';
  import { resolve } from '$app/paths';

  let tasks = $state<TaskDto[]>([]);
  let projects = $state<ProjectDto[]>([]);
  let loading = $state(true);
  let error = $state('');
  let loaded = false;

  const today = todayDateOnly();
  const weekLimit = $derived(dateOnlyInDays(7));
  const dueSoon = $derived(
    tasks
      .filter(
        (task) =>
          task.status !== 'done' &&
          (isOverdue(task.dueDate) ||
            (task.dueDate !== null && task.dueDate >= today && task.dueDate <= weekLimit)),
      )
      .toSorted((left, right) => (left.dueDate ?? '').localeCompare(right.dueDate ?? ''))
      .slice(0, 6),
  );
  const activeProjects = $derived(projects.filter((project) => project.status === 'active'));

  $effect(() => {
    if (!loaded) {
      loaded = true;
      void load();
    }
  });

  async function load(): Promise<void> {
    loading = true;
    error = '';
    try {
      [tasks, projects] = await Promise.all([loadMyTasks(), loadProjects()]);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load your home page.';
    } finally {
      loading = false;
    }
  }
</script>

<svelte:head>
  <title>Home · collab</title>
</svelte:head>

<div class="space-y-5">
  <header class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 class="text-2xl font-semibold">
        {session.user ? `Welcome back, ${session.user.name.split(' ')[0]}` : 'Home'}
      </h1>
      <p class="text-sm text-text-muted">What needs your attention today.</p>
    </div>
    <a
      href={resolve('/(app)/me')}
      class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-4 text-sm font-medium text-text hover:bg-surface-raised"
    >
      Open my work
    </a>
  </header>

  {#if loading}
    <div aria-busy="true" aria-label="Loading home" class="space-y-3">
      <Skeleton class="h-32 w-full" />
      <Skeleton class="h-40 w-full" />
    </div>
  {:else if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
    <Button variant="secondary" onclick={() => void load()}>Try again</Button>
  {:else}
    <section class="rounded-lg border border-border bg-surface p-4" aria-labelledby="due-heading">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="due-heading" class="text-base font-semibold">My tasks due soon</h2>
        <a
          href={resolve('/(app)/me/tasks')}
          class="text-sm text-accent underline-offset-2 hover:underline"
        >
          View all
        </a>
      </div>
      {#if dueSoon.length === 0}
        <p class="mt-2 text-sm text-text-muted">No tasks due in the next 7 days.</p>
      {:else}
        <ul class="mt-3 list-none divide-y divide-border p-0">
          {#each dueSoon as task (task.id)}
            <li>
              <a
                href={resolve('/(app)/me/tasks/[taskId]', { taskId: task.id })}
                class="flex flex-wrap items-center gap-2 py-2 text-sm hover:text-accent"
              >
                <span class="min-w-0 flex-1">{task.title}</span>
                <span
                  class={isOverdue(task.dueDate) ? 'font-medium text-danger' : 'text-text-muted'}
                >
                  {isOverdue(task.dueDate) ? 'Overdue' : 'Due'}
                  {formatDateOnly(task.dueDate)}
                </span>
              </a>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <section
      class="rounded-lg border border-border bg-surface p-4"
      aria-labelledby="projects-heading"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 id="projects-heading" class="text-base font-semibold">Active projects</h2>
        <a
          href={resolve('/(app)/projects')}
          class="text-sm text-accent underline-offset-2 hover:underline"
        >
          All projects
        </a>
      </div>
      {#if activeProjects.length === 0}
        <p class="mt-2 text-sm text-text-muted">No active projects yet.</p>
      {:else}
        <ul class="mt-3 grid gap-3 sm:grid-cols-2">
          {#each activeProjects.slice(0, 6) as project (project.id)}
            <li class="rounded-md border border-border p-3">
              <a
                href={resolve('/(app)/projects/[id]', { id: project.id })}
                class="flex items-center justify-between gap-2 text-sm font-medium hover:text-accent"
              >
                <span class="truncate">{project.name}</span>
                <span class="shrink-0 text-text-muted">{project.progress}%</span>
              </a>
              <ProgressBar
                value={project.progress}
                label={`${project.name} progress`}
                class="mt-2"
              />
              <p class="mt-1 text-xs text-text-muted">
                {project.members.length}
                {project.members.length === 1 ? 'member' : 'members'}
              </p>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <div class="grid gap-4 lg:grid-cols-3">
      <section aria-labelledby="events-heading">
        <div class="flex items-center justify-between gap-2">
          <h2 id="events-heading" class="text-base font-semibold">Today’s events</h2>
          <a
            href={resolve('/(app)/calendar')}
            class="text-sm text-accent underline-offset-2 hover:underline"
          >
            Calendar
          </a>
        </div>
        <div id="home-events-slot" class="mt-2">
          <HomeEvents />
        </div>
      </section>
      <section aria-labelledby="chat-heading">
        <h2 id="chat-heading" class="text-base font-semibold">Unread chat</h2>
        <div id="home-chat-slot" class="mt-2">
          <EmptyState title="No unread chat" description="New messages will appear here." />
        </div>
      </section>
      <section aria-labelledby="activity-heading">
        <div class="flex items-center justify-between gap-2">
          <h2 id="activity-heading" class="text-base font-semibold">Recent activity</h2>
          <a
            href={resolve('/(app)/me')}
            class="text-sm text-accent underline-offset-2 hover:underline"
          >
            View all
          </a>
        </div>
        <div id="home-activity-slot" class="mt-2">
          <ActivityFeed
            scope="personal"
            limit={5}
            showLoadMore={false}
            compact
            emptyTitle="No recent activity"
            emptyDescription="Workspace updates will appear here."
          />
        </div>
      </section>
    </div>
  {/if}
</div>
