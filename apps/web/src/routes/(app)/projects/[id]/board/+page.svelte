<script lang="ts">
  import { ApiRequestError } from '$lib/api/json';
  import Badge from '$lib/components/ui/Badge.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import Dialog from '$lib/components/ui/Dialog.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Skeleton from '$lib/components/ui/Skeleton.svelte';
  import Textarea from '$lib/components/ui/Textarea.svelte';
  import Toast from '$lib/components/ui/Toast.svelte';
  import TaskCard from '$lib/features/tasks/TaskCard.svelte';
  import { tasksApi, type TaskFilters } from '$lib/features/tasks/api';
  import {
    formatDateOnly,
    PRIORITY_LABELS,
    PRIORITY_ORDER,
    STATUS_LABELS,
    STATUS_ORDER,
  } from '$lib/features/tasks/labels';
  import { PROJECT_CONTEXT } from '$lib/features/projects/context';
  import { projectsApi } from '$lib/features/projects/api';
  import type {
    MilestoneDto,
    Priority,
    ProjectDto,
    TaskDto,
    TaskStatus,
    Visibility,
  } from '@collab/shared';
  import { replaceState } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { Plus } from 'lucide-svelte';
  import { getContext, onMount } from 'svelte';
  import { SvelteURLSearchParams } from 'svelte/reactivity';

  const { project } = getContext<{
    project: ProjectDto | null;
    refresh(): Promise<void>;
  }>(PROJECT_CONTEXT);

  type SortKey = 'title' | 'status' | 'priority' | 'assignee' | 'dueDate';

  let tasks = $state<TaskDto[]>([]);
  let milestones = $state<MilestoneDto[]>([]);
  let loading = $state(true);
  let loadError = $state('');
  let toast = $state('');
  let toastTone = $state<'info' | 'success' | 'error'>('info');
  let announcement = $state('');

  let view = $state<'board' | 'list'>('board');
  let q = $state('');
  let assignee = $state('');
  let priority = $state('');
  let milestoneId = $state('');
  let privateOnly = $state(false);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let loadedOnce = $state(false);

  let dragOverStatus = $state<TaskStatus | null>(null);
  let draggingId = $state<string | null>(null);
  let quickAdd = $state<Record<TaskStatus, string>>({
    todo: '',
    in_progress: '',
    in_review: '',
    done: '',
  });
  let quickBusy = $state<TaskStatus | null>(null);

  let createOpen = $state(false);
  let createStatus = $state<TaskStatus>('todo');
  let createTitle = $state('');
  let createDescription = $state('');
  let createPriority = $state<Priority>('medium');
  let createAssignee = $state('');
  let createDue = $state('');
  let createMilestone = $state('');
  let createVisibility = $state<Visibility>('public');
  let creating = $state(false);
  let createError = $state('');
  let createTitleError = $state('');
  let createTitleInput = $state<HTMLInputElement | null>(null);

  const projectId = $derived(project?.id ?? '');
  const readOnly = $derived(project?.status === 'archived');
  const members = $derived(project?.members ?? []);
  const canMove = $derived(!readOnly && Boolean(project));

  let sortKey = $state<SortKey>('status');
  let sortDirection = $state<'ascending' | 'descending'>('ascending');

  const milestoneById = $derived(new Map(milestones.map((item) => [item.id, item])));

  const visibleTasks = $derived.by(() => {
    let list = tasks;
    if (privateOnly) list = list.filter((task) => task.visibility === 'private');
    if (assignee === 'unassigned') list = list.filter((task) => task.assignee === null);
    return list;
  });

  function columnTasks(status: TaskStatus): TaskDto[] {
    const list = visibleTasks.filter((task) => task.status === status);
    if (status === 'done') {
      return list.toSorted(
        (a, b) => (b.completedAt ?? b.updatedAt) - (a.completedAt ?? a.updatedAt),
      );
    }
    return list.toSorted((a, b) =>
      a.position < b.position ? -1 : a.position > b.position ? 1 : 0,
    );
  }

  const columns = $derived(
    STATUS_ORDER.map((status) => ({
      status,
      label: STATUS_LABELS[status],
      items: columnTasks(status),
    })),
  );

  const lastIdByStatus = $derived(
    Object.fromEntries(
      STATUS_ORDER.map((status) => [status, columnTasks(status).at(-1)?.id ?? null]),
    ) as Record<TaskStatus, string | null>,
  );

  const sortedTasks = $derived.by(() => {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const factor = sortDirection === 'ascending' ? 1 : -1;
    return visibleTasks.toSorted((a, b) => {
      let result = 0;
      if (sortKey === 'title') result = collator.compare(a.title, b.title);
      else if (sortKey === 'status')
        result = STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status);
      else if (sortKey === 'priority')
        result = PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority);
      else if (sortKey === 'assignee')
        result = collator.compare(a.assignee?.name ?? '', b.assignee?.name ?? '');
      else if (sortKey === 'dueDate')
        result = (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
      return result * factor;
    });
  });

  onMount(() => {
    const params = page.url.searchParams;
    q = params.get('q') ?? '';
    assignee = params.get('assignee') ?? '';
    priority = params.get('priority') ?? '';
    milestoneId = params.get('milestone') ?? '';
    privateOnly = params.get('private') === '1';
    try {
      view = localStorage.getItem('projects.boardView') === 'list' ? 'list' : 'board';
    } catch {
      view = 'board';
    }
    void load(true);
  });

  async function load(initial = false): Promise<void> {
    if (!projectId) return;
    if (!initial) loading = true;
    loadError = '';
    try {
      const apiFilters: TaskFilters = {
        projectId,
        view: 'board',
        limit: 200,
      };
      if (q.trim()) apiFilters.q = q.trim();
      if (assignee && assignee !== 'unassigned') apiFilters.assigneeId = assignee;
      if (priority) apiFilters.priority = [priority];
      if (milestoneId) apiFilters.milestoneId = milestoneId;
      const [list, milestoneList] = await Promise.all([
        tasksApi.list(apiFilters),
        projectsApi.milestones(projectId).catch(() => []),
      ]);
      tasks = list.items;
      milestones = milestoneList;
    } catch (error) {
      loadError = error instanceof Error ? error.message : 'Could not load tasks.';
    } finally {
      loading = false;
      loadedOnce = true;
    }
  }

  function syncUrl(): void {
    const params = new SvelteURLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (assignee) params.set('assignee', assignee);
    if (priority) params.set('priority', priority);
    if (milestoneId) params.set('milestone', milestoneId);
    if (privateOnly) params.set('private', '1');
    const query = params.toString();
    const target = resolve('/(app)/projects/[id]/board', { id: projectId });
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved path plus filters
    replaceState(query ? `${target}?${query}` : target, {});
    void load();
  }

  function onSearchInput(): void {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => syncUrl(), 250);
  }

  function setView(next: 'board' | 'list'): void {
    view = next;
    try {
      localStorage.setItem('projects.boardView', next);
    } catch {
      // Persisting the preference is optional.
    }
  }

  function announceMove(task: TaskDto, status: TaskStatus, position: number): void {
    announcement = `Moved ${task.title} to ${STATUS_LABELS[status]}, position ${position}.`;
  }

  async function move(task: TaskDto, status: TaskStatus, afterId: string | null): Promise<void> {
    if (!canMove) return;
    const snapshot = tasks.map((item) => ({ ...item }));
    const target = tasks.filter((item) => item.status === status && item.id !== task.id);
    const afterIndex = afterId ? target.findIndex((item) => item.id === afterId) : -1;
    const position = afterIndex + 2;
    tasks = tasks.map((item) =>
      item.id === task.id
        ? {
            ...item,
            status,
            completedAt: status === 'done' ? (item.completedAt ?? Date.now()) : null,
          }
        : item,
    );
    try {
      const updated = await tasksApi.move(task.id, { status, afterId });
      tasks = tasks.map((item) => (item.id === updated.id ? updated : item));
      announceMove(updated, status, position);
    } catch (error) {
      tasks = snapshot;
      const message = error instanceof Error ? error.message : 'Could not move that task.';
      toast = message;
      toastTone = 'error';
      announcement = `Move failed. ${message}`;
    }
  }

  async function quickAddTask(status: TaskStatus, event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const title = quickAdd[status].trim();
    if (!title || readOnly) return;
    quickBusy = status;
    try {
      const created = await tasksApi.create({
        projectId,
        title,
        status,
        description: '',
        priority: 'medium',
        visibility: 'public',
      });
      tasks = [...tasks, created];
      quickAdd[status] = '';
      announcement = `Added ${created.title} to ${STATUS_LABELS[status]}.`;
    } catch (error) {
      toast = error instanceof Error ? error.message : 'Could not add the task.';
      toastTone = 'error';
    } finally {
      quickBusy = null;
    }
  }

  function openCreate(status: TaskStatus): void {
    createStatus = status;
    createTitle = '';
    createDescription = '';
    createPriority = 'medium';
    createAssignee = '';
    createDue = '';
    createMilestone = '';
    createVisibility = 'public';
    createError = '';
    createTitleError = '';
    createOpen = true;
  }

  async function submitCreate(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    createError = '';
    createTitleError = '';
    if (!createTitle.trim()) {
      createTitleError = 'Enter a task title.';
      createTitleInput?.focus();
      return;
    }
    creating = true;
    try {
      const created = await tasksApi.create({
        projectId,
        title: createTitle.trim(),
        description: createDescription.trim(),
        status: createStatus,
        priority: createPriority,
        visibility: createVisibility,
        assigneeId: createAssignee || null,
        dueDate: createDue || null,
        milestoneId: createMilestone || null,
      });
      tasks = [...tasks, created];
      createOpen = false;
      announcement = `Created ${created.title}.`;
    } catch (error) {
      createError =
        error instanceof ApiRequestError ? error.message : 'The task could not be created.';
    } finally {
      creating = false;
    }
  }

  async function loadMoreDone(): Promise<void> {
    const done = columnTasks('done');
    const cursor = done.at(-1)?.id;
    if (!cursor) return;
    try {
      const result = await tasksApi.list({ projectId, status: ['done'], cursor, limit: 50 });
      const existing = new Set(tasks.map((task) => task.id));
      tasks = [...tasks, ...result.items.filter((task) => !existing.has(task.id))];
    } catch (error) {
      toast = error instanceof Error ? error.message : 'Could not load more tasks.';
      toastTone = 'error';
    }
  }

  function handleDrop(status: TaskStatus, event: DragEvent): void {
    event.preventDefault();
    dragOverStatus = null;
    const id = draggingId ?? event.dataTransfer?.getData('text/plain');
    draggingId = null;
    if (!id) return;
    const task = tasks.find((item) => item.id === id);
    if (!task) return;
    const card = (event.target as Element | null)?.closest?.('[data-task-id]');
    const overId = card?.getAttribute('data-task-id') ?? null;
    const afterId = overId && overId !== id ? overId : (lastIdByStatus[status] ?? null);
    if (task.status === status && afterId === id) return;
    void move(task, status, afterId === id ? null : afterId);
  }

  function sortBy(key: SortKey): void {
    if (sortKey === key) {
      sortDirection = sortDirection === 'ascending' ? 'descending' : 'ascending';
    } else {
      sortKey = key;
      sortDirection = 'ascending';
    }
  }

  function sortIcon(key: SortKey): string {
    if (sortKey !== key) return '↕';
    return sortDirection === 'ascending' ? '↑' : '↓';
  }
</script>

<svelte:head>
  <title>{project ? `Board · ${project.name} · collab` : 'Board · collab'}</title>
</svelte:head>

<div class="space-y-4">
  <Toast message={toast} tone={toastTone} />
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  <div class="flex flex-wrap items-end justify-between gap-3">
    <h2 class="text-xl font-semibold">Tasks</h2>
    <div class="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="View" class="flex rounded-md border border-border p-0.5">
        <button
          type="button"
          aria-pressed={view === 'board'}
          onclick={() => setView('board')}
          class="min-h-9 rounded-sm px-3 text-sm text-text-muted aria-pressed:bg-surface-raised aria-pressed:text-text"
        >
          Board
        </button>
        <button
          type="button"
          aria-pressed={view === 'list'}
          onclick={() => setView('list')}
          class="min-h-9 rounded-sm px-3 text-sm text-text-muted aria-pressed:bg-surface-raised aria-pressed:text-text"
        >
          List
        </button>
      </div>
      {#if !readOnly}
        <Button onclick={() => openCreate('todo')}>
          <Plus size={16} aria-hidden="true" /> New task
        </Button>
      {/if}
    </div>
  </div>

  <section aria-label="Task filters" class="rounded-lg border border-border bg-surface p-3">
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Input label="Search tasks" type="search" bind:value={q} oninput={onSearchInput} />
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Assignee</span>
        <select
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
          bind:value={assignee}
          onchange={syncUrl}
        >
          <option value="">Anyone</option>
          <option value="me">Me</option>
          <option value="unassigned">Unassigned</option>
          {#each members as member (member.id)}
            <option value={member.id}>{member.name}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Priority</span>
        <select
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
          bind:value={priority}
          onchange={syncUrl}
        >
          <option value="">Any priority</option>
          {#each PRIORITY_ORDER as value (value)}
            <option {value}>{PRIORITY_LABELS[value]}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Milestone</span>
        <select
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
          bind:value={milestoneId}
          onchange={syncUrl}
        >
          <option value="">Any milestone</option>
          {#each milestones as milestone (milestone.id)}
            <option value={milestone.id}>{milestone.title}</option>
          {/each}
        </select>
      </label>
    </div>
    <label class="mt-3 flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        class="size-5 accent-[var(--accent)]"
        bind:checked={privateOnly}
        onchange={syncUrl}
      />
      Show private tasks only
    </label>
  </section>

  {#if loading && !loadedOnce}
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading tasks"
      class="grid grid-cols-1 gap-3 lg:grid-cols-4"
    >
      <Skeleton class="h-64 w-full" />
      <Skeleton class="h-64 w-full" />
      <Skeleton class="h-64 w-full" />
      <Skeleton class="h-64 w-full" />
    </div>
  {:else if loadError}
    <div role="alert" class="space-y-3">
      <p class="text-sm">{loadError}</p>
      <Button onclick={() => void load()}>Try again</Button>
    </div>
  {:else if view === 'board'}
    <div class="grid items-start gap-3 overflow-x-auto md:grid-cols-2 xl:grid-cols-4">
      {#each columns as column (column.status)}
        <section
          aria-labelledby={`column-${column.status}`}
          class="rounded-lg border border-border bg-surface p-2 {dragOverStatus === column.status
            ? 'outline-2 outline-[var(--accent)]'
            : ''}"
          ondragover={(event) => {
            event.preventDefault();
            dragOverStatus = column.status;
          }}
          ondragleave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              dragOverStatus = null;
            }
          }}
          ondrop={(event) => handleDrop(column.status, event)}
        >
          <header class="flex items-center justify-between px-1 pb-2">
            <h3 id={`column-${column.status}`} class="text-sm font-semibold">
              {column.label}
              <span class="ml-1 text-text-muted">({column.items.length})</span>
            </h3>
          </header>
          <ul class="min-h-16 list-none space-y-2 p-0">
            {#each column.items as task (task.id)}
              <li>
                <TaskCard
                  {task}
                  milestone={task.milestoneId ? milestoneById.get(task.milestoneId) : undefined}
                  {lastIdByStatus}
                  readOnly={!canMove}
                  ondragstart={(dragged) => (draggingId = dragged.id)}
                  onmove={(status, afterId) => void move(task, status, afterId)}
                />
              </li>
            {/each}
          </ul>
          {#if column.items.length === 0}
            <p class="px-1 py-3 text-xs text-text-muted">No tasks.</p>
          {/if}
          {#if column.status === 'done' && column.items.length >= 50}
            <Button variant="ghost" class="mt-2 w-full" onclick={() => void loadMoreDone()}>
              Load more
            </Button>
          {/if}
          {#if !readOnly}
            <form
              class="mt-2 flex gap-1"
              onsubmit={(event) => void quickAddTask(column.status, event)}
            >
              <label class="sr-only" for={`quick-${column.status}`}>Add to {column.label}</label>
              <input
                id={`quick-${column.status}`}
                bind:value={quickAdd[column.status]}
                placeholder="Add a task…"
                class="min-h-10 min-w-0 flex-1 rounded-md border border-border bg-bg px-2 text-sm text-text placeholder:text-text-muted"
              />
              <Button
                type="submit"
                variant="secondary"
                loading={quickBusy === column.status}
                aria-label={`Add task to ${column.label}`}
              >
                <Plus size={16} aria-hidden="true" />
              </Button>
            </form>
          {/if}
        </section>
      {/each}
    </div>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      role="region"
      aria-labelledby="task-table-caption"
      tabindex="0"
      class="overflow-x-auto rounded-lg border border-border"
    >
      <table class="w-full min-w-[44rem] text-left text-sm">
        <caption id="task-table-caption" class="sr-only">
          Tasks in {project?.name ?? 'this project'}, sortable by column
        </caption>
        <thead class="sticky top-0 z-10 bg-surface-raised text-text-muted">
          <tr>
            {#each [{ key: 'title', label: 'Title' }, { key: 'status', label: 'Status' }, { key: 'priority', label: 'Priority' }, { key: 'assignee', label: 'Assignee' }, { key: 'dueDate', label: 'Due' }] as const as column (column.key)}
              <th
                scope="col"
                class="px-3 py-2 font-medium"
                aria-sort={sortKey === column.key ? sortDirection : undefined}
              >
                <button
                  type="button"
                  class="flex min-h-6 w-full items-center gap-1 text-left hover:text-text"
                  {...{ 'aria-description': 'Sortable' } as unknown as Record<string, string>}
                  onclick={() => sortBy(column.key)}
                >
                  {column.label}
                  <span aria-hidden="true">{sortIcon(column.key)}</span>
                </button>
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each sortedTasks as task (task.id)}
            <tr class="border-t border-border">
              <td class="px-3 py-2">
                <a
                  href={resolve('/(app)/projects/[id]/tasks/[taskId]', {
                    id: projectId,
                    taskId: task.id,
                  })}
                  class="hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  {task.title}
                </a>
              </td>
              <td class="px-3 py-2">{STATUS_LABELS[task.status]}</td>
              <td class="px-3 py-2">
                <Badge tone={task.priority === 'urgent' ? 'danger' : 'neutral'}>
                  {PRIORITY_LABELS[task.priority]}
                </Badge>
              </td>
              <td class="px-3 py-2">{task.assignee?.name ?? 'Unassigned'}</td>
              <td class="px-3 py-2">
                {#if task.dueDate}
                  {formatDateOnly(task.dueDate)}
                {:else}
                  —
                {/if}
              </td>
            </tr>
          {:else}
            <tr>
              <td colspan="5" class="px-3 py-8 text-center text-text-muted">No tasks match.</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</div>

<Dialog
  bind:open={createOpen}
  title="New task"
  description="Private tasks are visible only to you until you publish them."
>
  <form class="space-y-3" onsubmit={(event) => void submitCreate(event)} novalidate>
    <div class="flex flex-col gap-1">
      <label for="new-task-title" class="text-sm font-medium text-text">Title</label>
      <input
        id="new-task-title"
        bind:this={createTitleInput}
        bind:value={createTitle}
        maxlength={500}
        required
        aria-invalid={createTitleError ? 'true' : undefined}
        aria-describedby={createTitleError ? 'new-task-title-error' : undefined}
        class="min-h-11 rounded-md border bg-surface px-3 text-sm text-text {createTitleError
          ? 'border-danger'
          : 'border-border'}"
      />
      {#if createTitleError}
        <p id="new-task-title-error" class="text-sm text-danger">{createTitleError}</p>
      {/if}
    </div>
    <Textarea label="Description" bind:value={createDescription} rows={4} maxlength={20000} />
    <div class="grid gap-3 sm:grid-cols-2">
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Status</span>
        <select
          bind:value={createStatus}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        >
          {#each STATUS_ORDER as status (status)}
            <option value={status}>{STATUS_LABELS[status]}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Priority</span>
        <select
          bind:value={createPriority}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        >
          {#each PRIORITY_ORDER as value (value)}
            <option {value}>{PRIORITY_LABELS[value]}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Assignee</span>
        <select
          bind:value={createAssignee}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        >
          <option value="">Unassigned</option>
          {#each members as member (member.id)}
            <option value={member.id}>{member.name}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Milestone</span>
        <select
          bind:value={createMilestone}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        >
          <option value="">No milestone</option>
          {#each milestones as milestone (milestone.id)}
            <option value={milestone.id}>{milestone.title}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1 text-sm">
        <span class="font-medium">Due date</span>
        <input
          type="date"
          bind:value={createDue}
          class="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
        />
      </label>
      <fieldset class="flex flex-col gap-1 text-sm">
        <legend class="font-medium">Visibility</legend>
        <label class="flex min-h-8 items-center gap-2">
          <input type="radio" bind:group={createVisibility} value="public" />
          Public — project members can see it
        </label>
        <label class="flex min-h-8 items-center gap-2">
          <input type="radio" bind:group={createVisibility} value="private" />
          Private — only you can see it
        </label>
      </fieldset>
    </div>
    {#if createError}
      <p role="alert" class="text-sm text-danger">{createError}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button variant="ghost" onclick={() => (createOpen = false)} disabled={creating}>
        Cancel
      </Button>
      <Button type="submit" loading={creating}>Create task</Button>
    </div>
  </form>
</Dialog>
