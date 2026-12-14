<!--
  My work: on mobile this is the "Me" hub of large link rows. On desktop the
  same links sit above a personal overview with due-soon counts and progress.
  Counts are text as well as numbers.
-->
<script lang="ts">
  /* eslint-disable svelte/no-navigation-without-resolve -- hub links are resolved when the list is built */
  import Button from '$lib/components/ui/Button.svelte';
  import ProgressBar from '$lib/components/ui/ProgressBar.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import ActivityFeed from '$lib/features/activity/ActivityFeed.svelte';
  import { loadMyProgress, loadMyTasks, loadMyTodos } from '$lib/features/personal/api';
  import {
    dateOnlyInDays,
    formatDateOnly,
    isOverdue,
    todayDateOnly,
  } from '$lib/features/tasks/labels';
  import { session } from '$lib/stores/session.svelte';
  import type { MeProgressDto, TaskDto } from '@collab/shared';
  import { resolve } from '$app/paths';
  import {
    BellRing,
    ChevronRight,
    FileText,
    ListTodo,
    NotebookPen,
    Settings as SettingsIcon,
    ShieldCheck,
    SquareCheckBig,
  } from 'lucide-svelte';

  let tasks = $state<TaskDto[]>([]);
  let progress = $state<MeProgressDto | null>(null);
  let openTodos = $state(0);
  let loading = $state(true);
  let error = $state('');
  let loaded = false;

  const today = todayDateOnly();
  const weekLimit = $derived(dateOnlyInDays(7));
  const openTasks = $derived(tasks.filter((task) => task.status !== 'done'));
  const overdue = $derived(openTasks.filter((task) => isOverdue(task.dueDate)));
  const dueSoon = $derived(
    openTasks.filter(
      (task) => task.dueDate !== null && task.dueDate >= today && task.dueDate <= weekLimit,
    ),
  );

  const hubLinks = $derived([
    { href: resolve('/(app)/me/tasks'), label: 'My tasks', icon: SquareCheckBig },
    { href: resolve('/(app)/me/todos'), label: 'Todos', icon: ListTodo },
    { href: resolve('/(app)/me/notes'), label: 'Notes', icon: NotebookPen },
    { href: resolve('/(app)/me/documents'), label: 'Documents', icon: FileText },
    { href: resolve('/(app)/me/reminders'), label: 'Reminders', icon: BellRing },
    { href: resolve('/settings'), label: 'Settings', icon: SettingsIcon },
    ...(session.isAdmin
      ? [{ href: resolve('/admin/members'), label: 'Admin', icon: ShieldCheck }]
      : []),
  ]);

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
      const [taskList, progressValue, todos] = await Promise.all([
        loadMyTasks(),
        loadMyProgress(),
        loadMyTodos(),
      ]);
      tasks = taskList;
      progress = progressValue;
      openTodos = [...todos.standalone, ...todos.fromTasks].filter((todo) => !todo.done).length;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not load your workspace.';
    } finally {
      loading = false;
    }
  }
</script>

<svelte:head>
  <title>My work · collab</title>
</svelte:head>

<div class="space-y-6">
  <header class="space-y-1">
    <h1 class="text-2xl font-semibold">My work</h1>
    <p class="text-sm text-text-muted">Private view of your tasks, todos and progress.</p>
  </header>

  <nav aria-label="Your workspace">
    <ul class="-mx-3 list-none space-y-1 p-0">
      {#each hubLinks as item (item.href)}
        <li>
          <a
            href={item.href}
            class="flex min-h-12 items-center gap-3 rounded-md px-3 py-2.5 text-sm text-text hover:bg-surface-hover"
          >
            <item.icon size={20} aria-hidden="true" class="shrink-0 text-text-muted" />
            <span class="min-w-0 flex-1 truncate font-medium">{item.label}</span>
            <ChevronRight size={18} aria-hidden="true" class="shrink-0 text-text-subtle" />
          </a>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="hidden space-y-5 lg:block">
    {#if loading}
      <div role="status" aria-busy="true" aria-label="Loading your workspace" class="space-y-3">
        <Skeleton class="h-24 w-full" />
        <Skeleton class="h-40 w-full" />
      </div>
    {:else if error}
      <div role="alert" class="space-y-3">
        <p class="text-sm text-danger">{error}</p>
        <Button variant="secondary" onclick={() => void load()}>Try again</Button>
      </div>
    {:else}
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <a
          href={resolve('/(app)/me/tasks')}
          class="rounded-lg bg-surface-raised p-4 hover:bg-surface-hover"
        >
          <p class="text-sm text-text-muted">Due in the next 7 days</p>
          <p class="mt-1 text-3xl font-semibold">{dueSoon.length}</p>
          <p class="mt-1 text-xs text-text-muted">
            {dueSoon.length === 1 ? 'task needs attention' : 'tasks need attention'}
          </p>
        </a>
        <a
          href={resolve('/(app)/me/tasks')}
          class="rounded-lg bg-surface-raised p-4 hover:bg-surface-hover"
        >
          <p class="text-sm text-text-muted">Overdue</p>
          <p class="mt-1 text-3xl font-semibold">{overdue.length}</p>
          <p class="mt-1 text-xs text-text-muted">
            {overdue.length === 1 ? 'task is past due' : 'tasks are past due'}
          </p>
        </a>
        <a
          href={resolve('/(app)/me/todos')}
          class="rounded-lg bg-surface-raised p-4 hover:bg-surface-hover"
        >
          <p class="text-sm text-text-muted">Open todos</p>
          <p class="mt-1 text-3xl font-semibold">{openTodos}</p>
          <p class="mt-1 text-xs text-text-muted">private to you</p>
        </a>
        <a
          href={resolve('/(app)/me/reminders')}
          class="rounded-lg bg-surface-raised p-4 hover:bg-surface-hover"
        >
          <p class="text-sm text-text-muted">Reminders</p>
          <p class="mt-1 text-3xl font-semibold">View</p>
          <p class="mt-1 text-xs text-text-muted">scheduled and past</p>
        </a>
        <a
          href={resolve('/(app)/me/notes')}
          class="rounded-lg bg-surface-raised p-4 hover:bg-surface-hover"
        >
          <p class="text-sm text-text-muted">Notes</p>
          <p class="mt-1 text-3xl font-semibold">Write</p>
          <p class="mt-1 text-xs text-text-muted">private to you</p>
        </a>
        <a
          href={resolve('/(app)/me/documents')}
          class="rounded-lg bg-surface-raised p-4 hover:bg-surface-hover"
        >
          <p class="text-sm text-text-muted">Documents</p>
          <p class="mt-1 text-3xl font-semibold">Upload</p>
          <p class="mt-1 text-xs text-text-muted">private files, 25 MB max</p>
        </a>
      </div>

      <section class="rounded-lg bg-surface-raised p-4" aria-labelledby="overdue-heading">
        <div class="flex items-center justify-between gap-2">
          <h2 id="overdue-heading" class="text-base font-semibold">Needs attention</h2>
          <a
            href={resolve('/(app)/me/tasks')}
            class="text-sm text-accent-fg underline-offset-2 hover:underline"
          >
            All my tasks
          </a>
        </div>
        {#if overdue.length === 0 && dueSoon.length === 0}
          <p class="mt-2 text-sm text-text-muted">Nothing due soon. You are caught up.</p>
        {:else}
          <ul class="mt-3 list-none divide-y divide-line p-0">
            {#each [...overdue, ...dueSoon.filter((task) => !overdue.some((item) => item.id === task.id))].slice(0, 6) as task (task.id)}
              <li>
                <a
                  href={resolve('/(app)/me/tasks/[taskId]', { taskId: task.id })}
                  class="flex flex-wrap items-center gap-2 py-2 text-sm hover:text-accent-fg"
                >
                  <span class="min-w-0 flex-1">{task.title}</span>
                  {#if isOverdue(task.dueDate)}
                    <span class="font-medium text-danger">
                      Overdue {formatDateOnly(task.dueDate)}
                    </span>
                  {:else}
                    <span class="text-text-muted">Due {formatDateOnly(task.dueDate)}</span>
                  {/if}
                </a>
              </li>
            {/each}
          </ul>
        {/if}
      </section>

      <section class="rounded-lg bg-surface-raised p-4" aria-labelledby="progress-heading">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id="progress-heading" class="text-base font-semibold">My progress</h2>
          {#if progress}
            <p class="text-sm text-text-muted">
              {progress.overall.done} of {progress.overall.total} assigned tasks done ({progress
                .overall.percent}%)
            </p>
          {/if}
        </div>
        {#if !progress || progress.projects.length === 0}
          <p class="mt-2 text-sm text-text-muted">No project assignments yet.</p>
        {:else}
          <ul class="mt-3 list-none space-y-3 p-0">
            {#each progress.projects as entry (entry.projectId)}
              <li class="flex flex-wrap items-center gap-3">
                <a
                  href={resolve('/(app)/projects/[id]', { id: entry.projectId })}
                  class="min-w-32 text-sm hover:text-accent-fg"
                >
                  {entry.name}
                </a>
                <ProgressBar
                  value={entry.percent}
                  label={`${entry.name} progress`}
                  class="min-w-40 flex-1"
                />
                <span class="text-sm text-text-muted">{entry.done}/{entry.total} done</span>
              </li>
            {/each}
          </ul>
        {/if}
      </section>

      <section aria-labelledby="feed-heading">
        <h2 id="feed-heading" class="text-base font-semibold">Recent activity</h2>
        <div id="personal-activity-slot" class="mt-2">
          <ActivityFeed
            scope="personal"
            limit={10}
            emptyTitle="No recent activity"
            emptyDescription="Project and workspace updates will appear here."
          />
        </div>
      </section>
    {/if}
  </div>
</div>
