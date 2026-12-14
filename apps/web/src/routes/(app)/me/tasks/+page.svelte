<!--
  My tasks: everything assigned to me plus personal tasks, grouped by project.
  Filters narrow the visible list; personal tasks are always first and marked private.
-->
<script lang="ts">
  import Button from '$lib/components/ui/Button.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import { loadMyTasks, loadProjects } from '$lib/features/personal/api';
  import { tasksApi } from '$lib/features/tasks/api';
  import {
    dateOnlyInDays,
    formatDateOnly,
    isOverdue,
    PRIORITY_LABELS,
    STATUS_LABELS,
    STATUS_ORDER,
    todayDateOnly,
  } from '$lib/features/tasks/labels';
  import type { ProjectDto, TaskDto, TaskStatus } from '@collab/shared';
  import { resolve } from '$app/paths';
  import { Lock } from 'lucide-svelte';

  let tasks = $state<TaskDto[]>([]);
  let projects = $state<ProjectDto[]>([]);
  let loading = $state(true);
  let error = $state('');
  let statusFilter = $state<'all' | TaskStatus>('all');
  let dueFilter = $state<'any' | 'overdue' | 'soon' | 'none'>('any');
  let quickTitle = $state('');
  let adding = $state(false);
  let message = $state('');

  const projectNames = $derived(
    Object.fromEntries(projects.map((project) => [project.id, project.name])) as Record<string, string>,
  );

  const filtered = $derived(
    tasks.filter((task) => {
      if (statusFilter !== 'all' && task.status !== statusFilter) return false;
      if (dueFilter === 'none' && task.dueDate) return false;
      if (dueFilter === 'overdue' && !isOverdue(task.dueDate)) return false;
      if (dueFilter === 'soon' && !isDueSoon(task.dueDate)) return false;
      return true;
    }),
  );

  const groups = $derived.by(() => {
    const buckets: { key: string; name: string; items: TaskDto[] }[] = [
      { key: 'overdue', name: 'Overdue', items: [] },
      { key: 'today', name: 'Today', items: [] },
      { key: 'week', name: 'Next 7 days', items: [] },
      { key: 'later', name: 'Later', items: [] },
      { key: 'none', name: 'No due date', items: [] },
      { key: 'done', name: 'Completed', items: [] },
    ];
    const today = todayDateOnly();
    const week = dateOnlyInDays(7);
    for (const task of filtered) {
      const bucket =
        task.status === 'done'
          ? 'done'
          : !task.dueDate
            ? 'none'
            : task.dueDate < today
              ? 'overdue'
              : task.dueDate === today
                ? 'today'
                : task.dueDate <= week
                  ? 'week'
                  : 'later';
      buckets.find((entry) => entry.key === bucket)?.items.push(task);
    }
    return buckets.filter((entry) => entry.items.length > 0);
  });
  const openCount = $derived(tasks.filter((task) => task.status !== 'done').length);

  let loaded = false;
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
      error = cause instanceof Error ? cause.message : 'Could not load your tasks.';
    } finally {
      loading = false;
    }
  }

  function isDueSoon(value: string | null): boolean {
    if (!value) return false;
    return value >= todayDateOnly() && value <= dateOnlyInDays(7);
  }

  async function addPersonal(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const title = quickTitle.trim();
    if (!title || adding || loading) return;
    adding = true;
    error = '';
    try {
      const created = await tasksApi.create({
        title,
        description: '',
        status: 'todo',
        priority: 'medium',
        visibility: 'private',
      });
      tasks = [created, ...tasks];
      quickTitle = '';
      message = `Personal task “${created.title}” added.`;
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not add that task.';
    } finally {
      adding = false;
    }
  }
</script>

<svelte:head>
  <title>My tasks · collab</title>
</svelte:head>

<div class="space-y-5">
  <header class="space-y-1">
    <h1 class="text-2xl font-semibold">My tasks</h1>
    <p class="text-sm text-text-muted">
      {openCount} open {openCount === 1 ? 'task' : 'tasks'} assigned to you or personal.
    </p>
  </header>

  <p role="status" aria-live="polite" class="sr-only">{message}</p>

  <section class="rounded-xl bg-surface p-4" aria-labelledby="quick-add-heading">
    <h2 id="quick-add-heading" class="text-sm font-semibold">Add a personal task</h2>
    <form class="mt-2 flex flex-wrap items-end gap-2" onsubmit={(event) => void addPersonal(event)}>
      <div class="min-w-48 flex-1">
        <Input label="Personal task title" bind:value={quickTitle} maxlength={500} />
      </div>
      <Button type="submit" loading={adding} disabled={!quickTitle.trim() || loading}>Add task</Button>
    </form>
    <p class="mt-2 flex items-center gap-1 text-xs text-text-muted">
      <Lock size={12} aria-hidden="true" />
      Personal tasks are visible only to you.
    </p>
  </section>

  <section aria-label="Task filters" class="rounded-xl bg-surface p-3">
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Status</span>
        <select
          bind:value={statusFilter}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        >
          <option value="all">Any status</option>
          {#each STATUS_ORDER as status (status)}
            <option value={status}>{STATUS_LABELS[status]}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Due</span>
        <select
          bind:value={dueFilter}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        >
          <option value="any">Any due date</option>
          <option value="overdue">Overdue</option>
          <option value="soon">Next 7 days</option>
          <option value="none">No due date</option>
        </select>
      </label>
    </div>
  </section>

  {#if error}
    <p role="alert" class="text-sm text-danger">{error}</p>
    <Button variant="secondary" onclick={() => void load()}>Try again</Button>
  {:else if loading}
    <div role="status" aria-busy="true" aria-label="Loading my tasks" class="space-y-3">
      <Skeleton class="h-24 w-full" />
      <Skeleton class="h-24 w-full" />
    </div>
  {:else if groups.length === 0}
    <EmptyState
      title="Nothing here"
      description={tasks.length === 0
        ? 'Add a personal task above, or ask a project admin to assign you work.'
        : 'No tasks match these filters.'}
    />
  {:else}
    {#each groups as group (group.key)}
      <section class="rounded-xl bg-surface p-4" aria-labelledby={`group-${group.key}`}>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 id={`group-${group.key}`} class="text-base font-semibold">{group.name}</h2>
          <span class="text-xs text-text-muted">{group.items.length}</span>
        </div>
        <ul class="mt-3 list-none divide-y divide-border p-0">
          {#each group.items as task (task.id)}
            <li>
              <a
                href={resolve('/(app)/me/tasks/[taskId]', { taskId: task.id })}
                class="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 hover:text-accent-fg"
              >
                <span class="w-full min-w-0 text-sm font-medium sm:w-auto sm:flex-1">{task.title}</span>
                {#if task.projectId}
                  <span class="text-xs text-text-subtle">{projectNames[task.projectId] ?? 'Project'}</span>
                {/if}
                {#if !task.projectId}
                  <span class="inline-flex items-center gap-1 text-xs text-text-muted">
                    <Lock size={12} aria-hidden="true" /> Private
                  </span>
                {/if}
                <span class="text-xs text-text-muted">{STATUS_LABELS[task.status]}</span>
                <span class="text-xs text-text-muted">{PRIORITY_LABELS[task.priority]}</span>
                {#if task.dueDate}
                  <span class="text-xs {isOverdue(task.dueDate) ? 'font-medium text-danger' : 'text-text-muted'}">
                    {isOverdue(task.dueDate) ? 'Overdue' : 'Due'} {formatDateOnly(task.dueDate)}
                  </span>
                {/if}
              </a>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  {/if}
</div>
